// The entry point on Matron's own Sprite.
//
//   node matron.mjs round            run tonight's round, or resume it
//   node matron.mjs round --fresh    run another one today
//   node matron.mjs check            try every connection, and change nothing
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { TheatreClient } from "@matron/theatre";
import { BoardFeed, postSnapshot } from "./board-feed.ts";
import { checkConnections } from "./check.ts";
import { ClaudePlanner } from "./claude-planner.ts";
import { ClaudeVoice } from "./claude-voice.ts";
import { admitToWard, readConfig } from "./config.ts";
import { GitHub } from "./github.ts";
import { Memory } from "./memory.ts";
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
if (command !== "round" && command !== "check") {
  console.error("Usage: node matron.mjs round [--fresh] | check");
  process.exit(2);
}

// Everything lives beside the program, on a disk that is never restored.
const here = fileURLToPath(new URL(".", import.meta.url));
const config = readConfig(`${here}ward.config.json`);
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
    const result = await runRound(ward, patients, { timezone: config.timezone, fresh: values.fresh, voice, gateway });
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
