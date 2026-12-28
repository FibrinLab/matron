// The parallel operating theatre, for visitors: three treatments written beforehand, tried at the same time, and judged afresh every time.
// GitHub and Claude take no part, and nothing goes into a patient's records.
import { randomUUID } from "node:crypto";
import {
  DAY_MS,
  type ForkingHost,
  type RepoFile,
  TRIO,
  type Trio,
  type TrioReport,
  type TrioRequest,
  buildPatch,
  countTests,
  readBaseline,
} from "@matron/shared";
import type { TheatreClient } from "@matron/theatre";
import { DRILL_HOLDER, HEARTBEAT_MS, drillInTheatre } from "./drill.ts";
import type { Memory } from "./memory.ts";
import { emptyTheatre } from "./put-back.ts";
import { type Case, clearCopies, emptyRoom, treatInParallel } from "./three-theatres.ts";

/** Each one opens three more Sprites for under a minute. */
export const TRIOS_PER_DAY = 20;

export interface TrioRoomOptions {
  memory: Memory;
  theatre: TheatreClient;
  host: ForkingHost;
  place: TrioReport["place"];
  source: (patient: string) => RepoFile[];
  limits: { testMs: number; restoreMs: number };
  pollMs: number;
  perDay?: number;
  now?: () => number;
}

export class TrioTheatre {
  readonly #options: TrioRoomOptions;
  readonly #now: () => number;
  #running: Promise<void> | null = null;

  constructor(options: TrioRoomOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    const { memory } = options;
    // Only this process runs them, so any that are still open were cut short by a crash.
    for (const trio of memory.openTrios()) memory.saveTrio(trio.step === "done" ? trio : { ...trio, step: "failed" }, true);
  }

  report(refusal: TrioReport["refusal"] = null): TrioReport {
    const { memory, place } = this.#options;
    return { place, busy: this.#running !== null, refusal, trio: memory.latestTrio() };
  }

  /** Starts, and answers at once. */
  start(_: TrioRequest): TrioReport {
    const { memory, theatre, perDay = TRIOS_PER_DAY } = this.#options;
    const now = this.#now();
    if (this.#running) return this.report("in-progress");
    if (memory.theatreFault(theatre.host.name) !== null) return this.report("out-of-service");
    if (memory.triosSince(now - DAY_MS) >= perDay) return this.report("limit");
    // A round waits for this, as it does for a drill.
    const id = `${DRILL_HOLDER}trio-${randomUUID()}`;
    if (!memory.takeLock(id, now)) return this.report(drillInTheatre(memory, now) ? "in-progress" : "round");

    const trio: Trio = {
      id, startedAt: now, finishedAt: null, step: "baseline", before: null, rooms: TRIO.treatments.map(({ letter }) => emptyRoom(letter)), chosen: null, untouched: null,
    };
    memory.saveTrio(trio, false);
    this.#running = this.#run(trio).finally(() => (this.#running = null));
    return this.report();
  }

  /** Destroys any copies that a crash left open. They have no spend limit of their own, so they can't be left for the next visitor to clear. */
  async sweep(): Promise<void> {
    const { memory, host } = this.#options;
    if (this.#running || memory.copies().length === 0) return;
    const id = `${DRILL_HOLDER}sweep-${randomUUID()}`;
    // Whoever holds the lock may still be using them.
    if (!memory.takeLock(id, this.#now())) return;
    try {
      await clearCopies(memory, host);
    } catch (error) {
      console.error(`A copy is still open: ${(error as Error).message}`);
    } finally {
      memory.releaseLock(id);
    }
  }

  async finished(): Promise<void> {
    await this.#running;
  }

  async #run(trio: Trio): Promise<void> {
    const { memory, theatre } = this.#options;
    let lost = false;
    const heartbeat = setInterval(() => (lost ||= !memory.heartbeat(trio.id, this.#now())), HEARTBEAT_MS);
    try {
      await this.#operate(trio, (change) => {
        if (lost) throw new Error("A round has taken over");
        memory.saveTrio(Object.assign(trio, change), false);
      });
    } catch (error) {
      console.error(`Three theatres: ${(error as Error).message}`);
      trio.step = "failed";
      memory.saveTrio(trio, false);
    }
    try {
      if (!lost) await emptyTheatre(theatre, this.#options.limits);
    } catch (error) {
      memory.closeTheatre(theatre.host.name, `Theatre couldn't be cleaned after three operations: ${(error as Error).message}`);
    } finally {
      clearInterval(heartbeat);
      memory.saveTrio(trio, true);
      memory.releaseLock(trio.id);
    }
  }

  async #operate(trio: Trio, update: (change: Partial<Trio>) => void): Promise<void> {
    const { memory, theatre, host, limits, pollMs, source } = this.#options;
    const files = source(TRIO.patient);
    const cases = TRIO.treatments.map(({ letter, path, find, replace }): Case => {
      const built = buildPatch(files, { edits: [{ path, find, replace }], newFiles: [] });
      if (!built.ok) throw new Error(built.reasons.join("; "));
      return { letter, patch: built.patch };
    });

    await clearCopies(memory, host);
    await emptyTheatre(theatre, limits);
    // It isn't a commit, and theatre only keeps it as a note.
    await theatre.admit({ id: trio.id, repo: `trio/${TRIO.patient}`, commit: "0".repeat(40), files });
    const [first, second] = await theatre.run({ kind: "baseline", testTimeoutMs: limits.testMs }, limits.testMs * 2 + 60_000);
    if (!first?.ran || !second?.ran) throw new Error("The test suite doesn't run in theatre");
    await host.checkpoint("baseline");
    const { sourceHash } = await theatre.health();
    update({ step: "copying", before: countTests(first) });

    const { chosen, untouched, rooms } = await treatInParallel({
      memory, theatre, host, baseline: readBaseline(first, second), sourceHash, cases, limits, pollMs, now: this.#now,
      changed: (step, now) => update({ step, rooms: structuredClone(now) }),
    });
    // A theatre that didn't open, or wouldn't go away, is a failure, whatever the others did.
    const whole = untouched && rooms.every(({ step, discarded }) => step === "judged" && discarded);
    update({ step: whole ? "done" : "failed", rooms, chosen, untouched, finishedAt: this.#now() });
  }
}
