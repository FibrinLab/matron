// Drills: a visitor picks a treatment, or writes a sum of their own, and Matron treats, judges and reverses it for real.
// GitHub and Claude take no part, and nothing goes into a patient's records.
import { randomUUID } from "node:crypto";
import {
  DAY_MS,
  DRILLS,
  type Drill,
  type DrillReport,
  type DrillRequest,
  type Formula,
  OWN,
  type RepoFile,
  buildPatch,
  countTests,
  judge,
  ownReplacement,
  readBaseline,
  readFormula,
  slipsPast,
} from "@matron/shared";
import type { TheatreClient } from "@matron/theatre";
import type { Memory } from "./memory.ts";
import { emptyTheatre, putBack } from "./put-back.ts";

/** Whoever holds the lock for visitors has a name that starts like this. */
export const DRILL_HOLDER = "drill-";
export const HEARTBEAT_MS = 30_000;
/** Each drill wakes two Sprites, and they have a monthly spend limit. */
export const DRILLS_PER_DAY = 30;

export interface DrillRoomOptions {
  memory: Memory;
  theatre: TheatreClient;
  place: DrillReport["place"];
  /** The source of a demo patient, such as `patient-sprout`. */
  source: (patient: string) => RepoFile[];
  limits: { testMs: number; restoreMs: number };
  perDay?: number;
  now?: () => number;
}

export class DrillRoom {
  readonly #options: DrillRoomOptions;
  readonly #now: () => number;
  #running: Promise<void> | null = null;

  constructor(options: DrillRoomOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    const { memory } = options;
    // Only this process runs drills, so any that are still open were cut short by a crash.
    for (const drill of memory.openDrills()) memory.saveDrill(drill.step === "done" ? drill : { ...drill, step: "failed" }, true);
    const holder = memory.lockHolder(this.#now());
    if (holder?.startsWith(DRILL_HOLDER)) memory.releaseLock(holder);
  }

  report(refusal: DrillReport["refusal"] = null): DrillReport {
    const { memory, place } = this.#options;
    return { place, busy: this.#running !== null, refusal, drill: memory.latestDrill(), tally: memory.drillTally() };
  }

  /** Starts a drill and answers at once. Everybody who asks for the report can follow it. */
  start(request: DrillRequest): DrillReport {
    const { memory, theatre, perDay = DRILLS_PER_DAY } = this.#options;
    const now = this.#now();
    if (this.#running) return this.report("in-progress");
    if (memory.theatreFault(theatre.host.name) !== null) return this.report("out-of-service");
    if (memory.drillsSince(now - DAY_MS) >= perDay) return this.report("limit");
    const id = DRILL_HOLDER + randomUUID();
    // The same lock as a round, so neither can walk in on the other.
    if (!memory.takeLock(id, now)) return this.report(drillInTheatre(memory, now) ? "in-progress" : "round");

    const drill: Drill = {
      id, treatment: request.treatment, formula: request.treatment === OWN.id ? readSum(request.formula).code : null, slipped: null, startedAt: now, step: "baseline",
      before: null, after: null, verdict: null, fixed: [], broken: [], reversal: null, restoreMs: null,
    };
    memory.saveDrill(drill, false);
    this.#running = this.#run(drill).finally(() => (this.#running = null));
    return this.report();
  }

  /** Resolves once theatre is free again. */
  async finished(): Promise<void> {
    await this.#running;
  }

  async #run(drill: Drill): Promise<void> {
    const { memory, theatre } = this.#options;
    let lost = false;
    const heartbeat = setInterval(() => (lost ||= !memory.heartbeat(drill.id, this.#now())), HEARTBEAT_MS);
    const update = (change: Partial<Drill>) => {
      if (lost) throw new Error("A round has taken over");
      memory.saveDrill(Object.assign(drill, change), false);
    };
    try {
      await this.#operate(drill, update);
    } catch (error) {
      console.error(`Drill ${drill.treatment}: ${(error as Error).message}`);
      drill.step = "failed";
      memory.saveDrill(drill, false);
    }
    try {
      // If a round has taken over, theatre is its business now.
      if (!lost) await emptyTheatre(theatre, this.#options.limits);
    } catch (error) {
      memory.closeTheatre(theatre.host.name, `Theatre couldn't be cleaned after a drill: ${(error as Error).message}`);
    } finally {
      clearInterval(heartbeat);
      memory.saveDrill(drill, true);
      memory.releaseLock(drill.id);
    }
  }

  async #operate(drill: Drill, update: (change: Partial<Drill>) => void): Promise<void> {
    const { theatre, limits, source } = this.#options;
    const own = drill.formula === null ? null : readSum(drill.formula);
    const { patient, path, find, replace } = own ? { ...OWN, replace: ownReplacement(own.code) } : DRILLS.find(({ id }) => id === drill.treatment)!;
    const files = source(patient);
    const built = buildPatch(files, { edits: [{ path, find, replace }], newFiles: [] });
    if (!built.ok) throw new Error(built.reasons.join("; "));
    const run = { testTimeoutMs: limits.testMs };
    const patience = limits.testMs * 2 + 60_000;

    await emptyTheatre(theatre, limits);
    // It isn't a commit, and theatre only keeps it as a note.
    await theatre.admit({ id: drill.id, repo: `drill/${patient}`, commit: "0".repeat(40), files });
    const [first, second] = await theatre.run({ kind: "baseline", ...run }, patience);
    if (!first?.ran || !second?.ran) throw new Error("The test suite doesn't run in theatre");
    const baseline = readBaseline(first, second);
    await theatre.host.checkpoint("baseline");
    const { sourceHash } = await theatre.health();

    update({ step: "treating", before: countTests(first) });
    const [after] = await theatre.run({ kind: "treat", files: built.patch.files, ...run }, patience);
    const { verdict, fixed, broken } = judge(baseline, after!);
    const named = (ids: string[]) => ids.filter((id) => id.includes(" > "));
    // Tests that vanished still count, so the total never shrinks to hide them.
    const { passed, total } = countTests(after!);
    const slipped = own && verdict === "better" ? slipsPast(own) : null;
    update({ step: "restoring", verdict, slipped, fixed: named(fixed), broken: named(broken), after: { passed, total: Math.max(total, drill.before!.total) } });

    // Even a good treatment is undone, because the next visitor needs the patient ill again.
    const { evidence, problem, tookMs } = await putBack(theatre, baseline, sourceHash, limits);
    const { restarted, markerGone, sourceMatches, testsMatch } = evidence;
    update({ step: problem ? "failed" : "done", reversal: { restarted, markerGone, sourceMatches, testsMatch }, restoreMs: tookMs });
    if (problem) throw new Error(problem);
  }
}

function readSum(text: string): Formula {
  const result = readFormula(text, OWN.variable);
  if (!result.ok) throw new Error(result.why);
  return result.formula;
}

/** True while a visitor has theatre, for a drill or for three operations at once. A round waits for it, and doesn't give up for the night. */
export const drillInTheatre = (memory: Memory, now: number): boolean => memory.lockHolder(now)?.startsWith(DRILL_HOLDER) ?? false;
