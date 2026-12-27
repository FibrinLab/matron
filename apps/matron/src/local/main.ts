// The local round, from the repo.
//
//   npm run round              today's round, or its result if it's already done
//   npm run round -- --fresh   another round today
//   npm run round -- --reset   forget everything first
//   npm run round -- --slow    pause at every step, so the board can be watched
//
// If the board is running (npm run board), it follows along.
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readConfig } from "../config.ts";
import { runLocalRound } from "./local-round.ts";

const { values } = parseArgs({
  options: { now: { type: "boolean" }, fresh: { type: "boolean", default: false }, reset: { type: "boolean", default: false }, slow: { type: "boolean", default: false } },
});
const root = fileURLToPath(new URL("../../../../", import.meta.url));
const finished = await runLocalRound({
  config: readConfig(`${root}ward.config.json`),
  patientsDir: `${root}patients`,
  dir: `${root}.ward/local`,
  intakeUrl: process.env.BOARD_INTAKE_URL ?? "http://127.0.0.1:8081",
  fresh: values.fresh,
  reset: values.reset,
  slow: values.slow,
});
if (!finished) process.exitCode = 1;
