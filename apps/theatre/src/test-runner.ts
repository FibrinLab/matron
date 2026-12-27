import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SuiteRun, TestResult } from "@matron/shared";
import { REPORTER_SOURCE } from "./reporter-source.ts";

const LOG_TAIL_BYTES = 8 * 1024;
const INSTALL_TIMEOUT_MS = 180_000;

interface Finished {
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  logTail: string;
}

const running = new Set<ChildProcess>();

/** Stops whatever is running, along with everything it started. */
export function killRunning(): void {
  for (const child of running) killGroup(child);
}

function killGroup(child: ChildProcess): void {
  try {
    process.kill(-child.pid!, "SIGKILL");
  } catch {
    // Already gone.
  }
}

function run(command: string, args: string[], cwd: string, env: Record<string, string>, timeoutMs: number): Promise<Finished> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    // Its own process group, so a timeout also stops anything the tests started.
    const child = spawn(command, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    running.add(child);
    let tail = Buffer.alloc(0);
    const keep = (chunk: Buffer) => {
      tail = Buffer.concat([tail, chunk]).subarray(-LOG_TAIL_BYTES);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child);
    }, timeoutMs);
    const settle = () => {
      clearTimeout(timer);
      running.delete(child);
    };
    child.once("error", (error) => {
      settle();
      reject(error);
    });
    // Anything the tests left running would otherwise hold the output open for ever.
    child.once("exit", () => killGroup(child));
    child.once("close", (exitCode) => {
      settle();
      resolve({ exitCode, timedOut, durationMs: Math.round(performance.now() - started), logTail: tail.toString("utf8") });
    });
  });
}

/** Only what's needed to run npm. Nothing else in theatre's own environment is passed on. */
function patientEnv(home: string, extra: Record<string, string> = {}): Record<string, string> {
  return { PATH: process.env.PATH ?? "", HOME: home, TMPDIR: home, CI: "1", LANG: "C.UTF-8", ...extra };
}

async function withScratch<T>(use: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "theatre-"));
  try {
    return await use(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Installs dependencies. No code from the repo or its packages runs here. */
export async function install(workspace: string): Promise<void> {
  if (!existsSync(join(workspace, "package-lock.json"))) throw new Error("There is no package-lock.json");
  await withScratch(async (scratch) => {
    const args = ["ci", "--ignore-scripts", "--no-audit", "--no-fund"];
    const result = await run("npm", args, workspace, patientEnv(scratch), INSTALL_TIMEOUT_MS);
    if (result.timedOut) throw new Error("npm ci timed out");
    if (result.exitCode !== 0) throw new Error(`npm ci failed with exit code ${result.exitCode}:\n${result.logTail}`);
  });
}

/** Runs the patient's own `npm test`, unchanged, and reads the results from our reporter. */
export async function runTests(workspace: string, timeoutMs: number): Promise<SuiteRun> {
  return withScratch(async (scratch) => {
    const reporter = join(scratch, "reporter.mjs");
    const output = join(scratch, "results.jsonl");
    writeFileSync(reporter, REPORTER_SOURCE);
    const NODE_OPTIONS = [
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      `--test-reporter=${quote(reporter)}`,
      `--test-reporter-destination=${quote(output)}`,
    ].join(" ");
    const result = await run("npm", ["test"], workspace, patientEnv(scratch, { NODE_OPTIONS }), timeoutMs);
    const { tests, finished } = readResults(output);
    return {
      ran: finished && !result.timedOut && tests.some((test) => test.id.includes(" > ")),
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      tests,
      logTail: result.logTail,
    };
  });
}

const quote = (path: string) => `"${path.replace(/["\\]/g, "\\$&")}"`;

function readResults(file: string): { tests: TestResult[]; finished: boolean } {
  const tests: TestResult[] = [];
  let finished = false;
  if (!existsSync(file)) return { tests, finished };
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line === "") continue;
    try {
      const entry = JSON.parse(line);
      if (entry.finished) finished = true;
      else tests.push(entry);
    } catch {
      // A half-written line, from a run that was stopped.
      return { tests, finished: false };
    }
  }
  return { tests, finished };
}
