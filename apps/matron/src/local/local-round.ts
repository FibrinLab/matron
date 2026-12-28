// A full round on a laptop, with no accounts: a fake GitHub, scripted plans in
// place of Claude, and a real theatre process. If a board is running, it follows along.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { LocalTheatreHost, TheatreClient } from "@matron/theatre";
import { BoardFeed, postSnapshot } from "../board-feed.ts";
import { type Config, admitToWard } from "../config.ts";
import { GitHub } from "../github.ts";
import { Memory } from "../memory.ts";
import { runRound } from "../round.ts";
import { buildSnapshot } from "../snapshot.ts";
import { DEFAULT_LIMITS, type Ward } from "../ward.ts";
import { DEMO_SCRIPT, seedDemo } from "./demo.ts";
import { FakeGitHub, behindGateway } from "./fake-github.ts";
import { ScriptedPlanner } from "./scripted-planner.ts";

const SLOW_STEP_MS = 5500;

export interface LocalRound {
  config: Config;
  /** The demo repos' source. */
  patientsDir: string;
  /** Where the round keeps its memory and its theatre. */
  dir: string;
  intakeUrl: string;
  /** Theatre's program, when it isn't the one beside the local host. */
  theatreEntry?: string;
  /** Another round today. */
  fresh?: boolean;
  /** Forget everything first. */
  reset?: boolean;
  /** Pause at every step, so the board can be watched. */
  slow?: boolean;
}

/** Returns whether the round finished. */
export async function runLocalRound({ config, patientsDir, dir, intakeUrl, theatreEntry, fresh = false, reset = false, slow = false }: LocalRound): Promise<boolean> {
  if (reset) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });

  const owner = config.patients[0]!.repo.split("/")[0]!;
  const githubFile = `${dir}/github.json`;
  const remembered = existsSync(githubFile) ? JSON.parse(readFileSync(githubFile, "utf8")) : undefined;
  const fake = new FakeGitHub(Date.now, remembered);
  if (!remembered) seedDemo(fake, owner, patientsDir);

  const memory = new Memory(`${dir}/ward.sqlite`);
  const patients = admitToWard(memory, config);
  const gateway = { baseUrl: "https://gateway.local", fetch: behindGateway(patients.map(({ repo }) => repo), fake.fetch) };
  const theatreName = config.theatres[0]!;
  const board = new BoardFeed(async (restoring) => {
    const snapshot = buildSnapshot(memory, patients, { mode: "rehearsal", theatre: theatreName, restoring, now: Date.now() });
    await postSnapshot(intakeUrl, snapshot).catch((error) => {
      // No board running is normal. A board that refuses a snapshot is a bug.
      if (!(error instanceof TypeError)) console.error(error.message);
    });
    if (slow) await sleep(SLOW_STEP_MS);
  });
  const host = new LocalTheatreHost(theatreName, `${dir}/${theatreName}`, {}, theatreEntry);

  console.log("Local round. GitHub is a stand-in and the treatments are scripted, but the tests, the harm and the reversal are real.\n");
  try {
    await host.open();
    const ward: Ward = {
      memory,
      github: new GitHub(gateway),
      planner: new ScriptedPlanner(DEMO_SCRIPT(owner)),
      theatre: new TheatreClient(host, 200),
      copier: config.theatresAtOnce === 3 ? host : null,
      limits: { ...DEFAULT_LIMITS, operationsPerRound: config.operationsPerRound, tokensPerRound: config.tokensPerRound },
      board,
      now: Date.now,
      log: (line) => console.log(line),
    };
    const result = await runRound(ward, patients, { timezone: config.timezone, fresh, voice: null, gateway });
    await board.changed();
    if (result.status === "already-done") console.log(`Round ${result.roundId} is already done, so nothing was changed. Its handover:`);
    if ("handover" in result) {
      console.log(`\n${result.handover}`);
      return true;
    }
    console.log(result.status === "busy" ? "Another round is already running." : result.reason);
    return false;
  } finally {
    writeFileSync(githubFile, JSON.stringify(fake.state));
    await host.kill();
    memory.close();
  }
}
