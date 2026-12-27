// The entry point on Matron's own Sprite.
//
//   node matron.mjs round            run tonight's round, or resume it
//   node matron.mjs round --fresh    run another one today
//   node matron.mjs check            try every connection, and change nothing
//   node matron.mjs drills           answer Reception's requests for drills. Needs no GitHub or Claude
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { TheatreClient } from "@matron/theatre";
import { BoardFeed, postSnapshot } from "./board-feed.ts";
import { checkConnections } from "./check.ts";
import { ClaudePlanner } from "./claude-planner.ts";
import { ClaudeVoice } from "./claude-voice.ts";
import { admitToWard, readConfig } from "./config.ts";
import { createDrillServer } from "./drill-server.ts";
import { DrillRoom, drillInTheatre } from "./drill.ts";
import { GitHub } from "./github.ts";
import { Memory } from "./memory.ts";
import { readFolder } from "./read-folder.ts";
import { runRound } from "./round.ts";
import { readSettings } from "./settings.ts";
import { buildSnapshot } from "./snapshot.ts";
import { SpriteTheatreHost } from "./sprite-host.ts";
import { DEFAULT_LIMITS, type Ward } from "./ward.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { fresh: { type: "boolean", default: false }, now: { type: "boolean", default: false } },
});
const command = positionals[0];
if (command !== "round" && command !== "check" && command !== "drills") {
  console.error("Usage: node matron.mjs round [--fresh] | check | drills");
  process.exit(2);
}

// Everything lives beside the program, on a disk that is never restored.
const here = fileURLToPath(new URL(".", import.meta.url));
const config = readConfig(`${here}ward.config.json`);
if (command === "drills") {
  const { CLEAN_CHECKPOINT: clean, HOST: host = "127.0.0.1", PORT: port = "8090" } = process.env;
  if (!clean) throw new Error("Set CLEAN_CHECKPOINT to theatre's clean checkpoint");
  const room = new DrillRoom({
    memory: new Memory(`${here}ward.sqlite`),
    theatre: new TheatreClient(new SpriteTheatreHost(config.theatres[0]!, clean), 1000),
    place: "sprites",
    source: (patient) => readFolder(`${here}patients/${patient}`),
    // The demo patients take a second or two. Anything longer is a fault, and nobody should have to watch it.
    limits: { testMs: 30_000, restoreMs: DEFAULT_LIMITS.restoreMs },
  });
  createDrillServer(room).listen(Number(port), host, () => console.log(`drills listening on ${port}`));
} else await work(command);

async function work(command: "round" | "check"): Promise<void> {
  const settings = readSettings(`${here}settings.json`);
  const gateway = { baseUrl: settings.githubGateway.replace(/\/$/, "") };
  // The gateway swaps the placeholder for the real key.
  const claude = new Anthropic({ baseURL: settings.claudeGateway, apiKey: "held-by-the-gateway", authToken: null });
  const github = new GitHub(gateway);
  const theatre = new TheatreClient(new SpriteTheatreHost(config.theatres[0]!, settings.cleanCheckpoint));

  if (command === "check") {
    const results = await checkConnections({ config, settings, gateway, github, claude, theatre });
    for (const { name, problem } of results) console.log(problem === null ? `ok    ${name}` : `FAIL  ${name}: ${problem}`);
    process.exitCode = results.some(({ problem }) => problem !== null) ? 1 : 0;
  } else {
    const memory = new Memory(`${here}ward.sqlite`);
    try {
      const patients = admitToWard(memory, config);
      const { boardIntake } = settings;
      const board = new BoardFeed(
        boardIntake === null
          ? null
          : async (restoring) => {
              const snapshot = buildSnapshot(memory, patients, { mode: "live", theatre: theatre.host.name, restoring, now: Date.now() });
              await postSnapshot(boardIntake, snapshot).catch((error) => console.error((error as Error).message));
            },
      );
      const ward: Ward = {
        memory,
        github,
        planner: new ClaudePlanner(claude, config.models.treatment),
        theatre,
        limits: { ...DEFAULT_LIMITS, operationsPerRound: config.operationsPerRound, tokensPerRound: config.tokensPerRound },
        board,
        now: Date.now,
        log: (line) => console.log(`${new Date().toISOString()} ${line}`),
      };
      const voice = new ClaudeVoice(claude, config.models.voice);
      const run = () => runRound(ward, patients, { timezone: config.timezone, fresh: values.fresh, voice, gateway });
      let result = await run();
      // A visitor's drill is over in a minute or so. Another round isn't worth waiting for.
      for (const giveUpAt = Date.now() + 10 * 60_000; result.status === "busy" && drillInTheatre(memory, Date.now()) && Date.now() < giveUpAt; ) {
        await sleep(1000);
        result = await run();
      }
      await board.changed();
      if ("handover" in result) console.log(`${result.status}\n\n${result.handover}`);
      else {
        console.error(result.status === "busy" ? "Another round is already running." : result.reason);
        process.exitCode = 1;
      }
    } finally {
      memory.close();
    }
  }
}
