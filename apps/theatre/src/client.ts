import { setTimeout as sleep } from "node:timers/promises";
import type { AdmissionRequest, Job, JobRequest, SuiteRun, TheatreHealth, TheatreHost } from "@matron/shared";

/** The theatre didn't do as asked: it refused, broke, vanished or ran out of time. */
export class TheatreError extends Error {}

export class TheatreClient {
  readonly host: TheatreHost;
  readonly #pollMs: number;

  constructor(host: TheatreHost, pollMs = 3000) {
    this.host = host;
    this.#pollMs = pollMs;
  }

  health(): Promise<TheatreHealth> {
    return this.#call("GET", "/health");
  }

  async admit(request: AdmissionRequest): Promise<string> {
    return (await this.#call<{ sourceHash: string }>("POST", "/admissions", request)).sourceHash;
  }

  /** Runs a job to the end, or gives up after `timeoutMs`. */
  async run(request: JobRequest, timeoutMs: number): Promise<SuiteRun[]> {
    const deadline = Date.now() + timeoutMs;
    let job = await this.#call<Job>("POST", "/jobs", request);
    while (job.status === "running") {
      if (Date.now() >= deadline) throw new TheatreError(`The ${request.kind} job ran out of time`);
      await sleep(Math.min(this.#pollMs, Math.max(0, deadline - Date.now())));
      job = await this.#call<Job>("GET", `/jobs/${job.id}`);
    }
    if (job.status === "failed") throw new TheatreError(`The ${request.kind} job failed: ${job.error}`);
    return job.runs;
  }

  /** Waits for theatre to come back as a different process. */
  async waitForRestart(oldProcessId: string | null, timeoutMs: number): Promise<TheatreHealth> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const health = await this.health().catch(() => null);
      if (health && health.processId !== oldProcessId) return health;
      if (Date.now() >= deadline) throw new TheatreError("Theatre didn't come back after the restore");
      await sleep(Math.min(this.#pollMs, 1000));
    }
  }

  /** Waits for a new theatre to answer at all. */
  async waitUntilOpen(timeoutMs: number): Promise<TheatreHealth> {
    return this.waitForRestart(null, timeoutMs);
  }

  async #call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    let text: string;
    try {
      response = await fetch(this.host.url() + path, {
        method,
        signal: AbortSignal.timeout(30_000),
        ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
      });
      text = await response.text();
    } catch (error) {
      throw new TheatreError(`Theatre can't be reached: ${(error as Error).message}`);
    }
    if (!response.ok) throw new TheatreError(`Theatre answered ${response.status}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }
}
