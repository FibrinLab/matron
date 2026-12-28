// The ward on your own machine: the real board and a rehearsed round. No accounts, and nothing is left behind.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Config } from "../../matron/src/config.ts";
import { DEMO_PATIENTS } from "../../matron/src/local/demo.ts";
import { openLocalDrills } from "../../matron/src/local/drills.ts";
import { runLocalRound } from "../../matron/src/local/local-round.ts";
import { assetsDir } from "./assets.ts";

const DEMO_CONFIG: Config = {
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  operationsPerRound: 2,
  tokensPerRound: 200_000,
  models: { treatment: "scripted", voice: "scripted" },
  theatres: ["theatre-1"],
  theatresAtOnce: 3,
  owner: "you",
  patients: DEMO_PATIENTS.map((name, index) => ({
    bed: index + 1,
    repo: `st-sprites/${name}`,
    defaultBranch: "main",
    ciWorkflow: ".github/workflows/ci.yml",
    status: "active",
    public: true,
  })),
};

const isFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const probe = createServer().once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });

/** `fast` runs the round without pausing at each step. `exit` stops afterwards instead of leaving the board up. */
export async function demo({ port, fast, exit }: { port: number; fast: boolean; exit: boolean }): Promise<void> {
  if (!Number.isInteger(port) || port < 1 || port > 65_534) throw new Error("--port has to be a number from 1 to 65534.");
  const intakePort = port + 1;
  for (const wanted of [port, intakePort]) {
    if (!(await isFree(wanted))) throw new Error(`Something is already using port ${wanted}. Try another with --port.`);
  }

  const dir = mkdtempSync(join(tmpdir(), "matron-demo-"));
  const children: ChildProcess[] = [];
  // Synchronous, so it still finishes when Ctrl+C is what ended the demo.
  const tidy = () => {
    for (const child of children) child.kill("SIGKILL");
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  };
  process.once("exit", tidy);
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => process.exit(0));

  for (const name of ["reception", "patients"]) {
    mkdirSync(join(dir, name));
    const { status, error, stderr } = spawnSync("tar", ["-xzf", `${assetsDir}${name}.tgz`, "-C", join(dir, name)], { encoding: "utf8" });
    if (status !== 0) throw new Error(`The ${name} couldn't be unpacked: ${error?.message ?? stderr}`);
  }
  const drills = await openLocalDrills({ patientsDir: join(dir, "patients"), dir: join(dir, "drills"), port: 0, theatreEntry: `${assetsDir}theatre.mjs` });
  const env = {
    ...process.env,
    DRILL_URL: drills,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    RECEPTION_DATA: join(dir, "data"),
    HOST: "127.0.0.1",
    HOSTNAME: "127.0.0.1",
    PORT: String(port),
    INTAKE_PORT: String(intakePort),
  };
  for (const program of [join(dir, "reception/intake.mjs"), join(dir, "reception/apps/reception/server.js")]) {
    const child = spawn(process.execPath, [program], { env, stdio: ["ignore", "ignore", "inherit"] });
    child.once("exit", (code) => {
      console.error(`The board stopped by itself, with exit code ${code}.`);
      process.exit(1);
    });
    children.push(child);
  }
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  while (!(await fetch(`${url}/api/board`).then((response) => response.ok, () => false))) {
    if (Date.now() > deadline) throw new Error("The board didn't start within 30 seconds.");
    await sleep(250);
  }
  console.log(`\n  The ward board: http://localhost:${port}\n`);

  const finished = await runLocalRound({
    config: DEMO_CONFIG,
    patientsDir: join(dir, "patients"),
    dir: join(dir, "ward"),
    intakeUrl: `http://127.0.0.1:${intakePort}`,
    theatreEntry: `${assetsDir}theatre.mjs`,
    slow: !fast,
  });
  if (exit || !finished) process.exit(finished ? 0 : 1);
  console.log(`\nThe board is still at http://localhost:${port}. Press Ctrl+C to close the ward.`);
}
