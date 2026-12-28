import { type ChildProcess, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SuiteRun, TestResult } from "@matron/shared";
import { REPORTER_SOURCE } from "./reporter-source.ts";
import type { Sandbox } from "./sandbox.ts";

const LOG_TAIL_BYTES = 8 * 1024;
const INSTALL_TIMEOUT_MS = 180_000;

interface Finished {
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  logTail: string;
}

const running = new Map<ChildProcess, Sandbox | null>();

/** Stops whatever is running, along with everything it started. */
export function killRunning(): void {
  for (const [child, sandbox] of running) killGroup(child, sandbox);
}

function killGroup(child: ChildProcess, sandbox: Sandbox | null): void {
  sandbox?.kill();
  try {
    process.kill(-child.pid!, "SIGKILL");
  } catch {
    // Already gone.
  }
}

function run(command: string, args: string[], cwd: string, env: Record<string, string>, timeoutMs: number, sandbox: Sandbox | null = null): Promise<Finished> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    // Its own process group, so a timeout also stops anything the tests started.
    const child = spawn(command, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    running.set(child, sandbox);
    let tail = Buffer.alloc(0);
    const keep = (chunk: Buffer) => {
      tail = Buffer.concat([tail, chunk]).subarray(-LOG_TAIL_BYTES);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child, sandbox);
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
    child.once("exit", () => killGroup(child, sandbox));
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

async function withScratch<T>(sandbox: Sandbox | null, use: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "theatre-"));
  try {
    return await use(dir);
  } finally {
    if (sandbox) sandbox.remove(dir);
    else rmSync(dir, { recursive: true, force: true });
  }
}

/** Installs dependencies. No code from the repo or its packages runs here. */
export async function install(workspace: string): Promise<void> {
  if (!existsSync(join(workspace, "package-lock.json"))) throw new Error("There is no package-lock.json");
  await withScratch(null, async (scratch) => {
    // A Sprite that may only reach npm gets there through Fly's own certificate, which npm has to be told to trust.
    const { NODE_EXTRA_CA_CERTS } = process.env;
    const env = patientEnv(scratch, NODE_EXTRA_CA_CERTS ? { NODE_EXTRA_CA_CERTS } : {});
    const args = ["ci", "--ignore-scripts", "--no-audit", "--no-fund"];
    const result = await run("npm", args, workspace, env, INSTALL_TIMEOUT_MS);
    if (result.timedOut) throw new Error("npm ci timed out");
    if (result.exitCode !== 0) throw new Error(`npm ci failed with exit code ${result.exitCode}:\n${result.logTail}`);
  });
}

/** Runs the patient's own `npm test`, unchanged, and reads the results from our reporter. Local mode has no sandbox. */
export async function runTests(workspace: string, timeoutMs: number, sandbox: Sandbox | null = null): Promise<SuiteRun> {
  return withScratch(sandbox, async (scratch) => {
    const reporter = join(scratch, "reporter.mjs");
    const output = join(scratch, "results.jsonl");
    writeFileSync(reporter, REPORTER_SOURCE);
    // The patient is a different user, and has to be able to write the results.
    if (sandbox) chmodSync(scratch, 0o777);
    const seen = (path: string) => (sandbox ? path.replace(scratch, sandbox.scratch) : path);
    const NODE_OPTIONS = [
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      `--test-reporter=${quote(seen(reporter))}`,
      `--test-reporter-destination=${quote(seen(output))}`,
    ].join(" ");
    const env = patientEnv(scratch, { NODE_OPTIONS });
    const [command, args] = sandbox ? sandbox.wrap(workspace, scratch, env, ["npm", "test"]) : ["npm", ["test"]];
    const result = await run(command, args, workspace, env, timeoutMs, sandbox);
    const { tests, finished } = readResults(output);
    return {
      ran: finished && !result.timedOut && tests.length > 0,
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
