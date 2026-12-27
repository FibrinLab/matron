// A full round on a laptop, with no accounts: a fake GitHub, scripted plans in
// place of Claude, and a real theatre process.
//
//   npm run round              today's round, or its result if it's already done
//   npm run round -- --fresh   another round today
//   npm run round -- --reset   forget everything first
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { LocalTheatreHost, TheatreClient } from "@matron/theatre";
import { admitToWard, readConfig } from "../config.ts";
import { GitHub } from "../github.ts";
import { Memory } from "../memory.ts";
import { runRound } from "../round.ts";
import { DEFAULT_LIMITS, type Ward } from "../ward.ts";
import { DEMO_SCRIPT, seedDemo } from "./demo.ts";
import { FakeGitHub, behindGateway } from "./fake-github.ts";
import { ScriptedPlanner } from "./scripted-planner.ts";

const { values } = parseArgs({
  options: { now: { type: "boolean" }, fresh: { type: "boolean", default: false }, reset: { type: "boolean", default: false } },
});

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const dir = `${root}.ward/local`;
if (values.reset) rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

const config = readConfig(`${root}ward.config.json`);
const owner = config.patients[0]!.repo.split("/")[0]!;
const githubFile = `${dir}/github.json`;
const remembered = existsSync(githubFile) ? JSON.parse(readFileSync(githubFile, "utf8")) : undefined;
const fake = new FakeGitHub(Date.now, remembered);
if (!remembered) seedDemo(fake, owner, `${root}patients`);

const memory = new Memory(`${dir}/ward.sqlite`);
const patients = admitToWard(memory, config);
const gateway = { baseUrl: "https://gateway.local", fetch: behindGateway(patients.map(({ repo }) => repo), fake.fetch) };
const host = new LocalTheatreHost(config.theatres[0]!, `${dir}/${config.theatres[0]}`);

console.log("Local round. GitHub is a stand-in and the treatments are scripted, but the tests, the harm and the reversal are real.\n");
try {
  await host.open();
  const ward: Ward = {
    memory,
    github: new GitHub(gateway),
    planner: new ScriptedPlanner(DEMO_SCRIPT(owner)),
    theatre: new TheatreClient(host, 200),
    limits: { ...DEFAULT_LIMITS, operationsPerRound: config.operationsPerRound, tokensPerRound: config.tokensPerRound },
    now: Date.now,
    log: (line) => console.log(line),
  };
  const result = await runRound(ward, patients, { timezone: config.timezone, fresh: values.fresh, voice: null, gateway });
  if (result.status === "already-done") console.log(`Round ${result.roundId} is already done, so nothing was changed. Its handover:`);
  if ("handover" in result) console.log(`\n${result.handover}`);
  else {
    console.log(result.status === "busy" ? "Another round is already running." : result.reason);
    process.exitCode = 1;
  }
} finally {
  writeFileSync(githubFile, JSON.stringify(fake.state));
  await host.kill();
  memory.close();
}
