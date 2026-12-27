// The drill: a visitor picks a treatment, and Matron does the rest for real (spec section 11).
import { z } from "zod";
import { DRILLS, type DrillId } from "./drill-list.ts";

export const DrillRequest = z.strictObject({ treatment: z.enum(DRILLS.map(({ id }) => id) as [DrillId, ...DrillId[]]) });

const count = z.strictObject({ passed: z.number().int().nonnegative(), total: z.number().int().nonnegative() });
const tests = z.array(z.string().max(300)).max(50);

export const Drill = z.strictObject({
  id: z.string().max(60),
  treatment: DrillRequest.shape.treatment,
  startedAt: z.number().int(),
  /** `failed` means it couldn't be finished, or the reversal couldn't be proved. */
  step: z.enum(["baseline", "treating", "restoring", "done", "failed"]),
  before: count.nullable(),
  after: count.nullable(),
  verdict: z.enum(["better", "worse", "no-change"]).nullable(),
  fixed: tests,
  broken: tests,
  reversal: z.strictObject({ restarted: z.boolean(), markerGone: z.boolean(), sourceMatches: z.boolean(), testsMatch: z.boolean() }).nullable(),
  /** From asking for the restore to a new process answering. */
  restoreMs: z.number().int().nonnegative().nullable(),
});
export type Drill = z.infer<typeof Drill>;

export const DrillReport = z.strictObject({
  /** On a laptop, a checkpoint is a copy of a folder. The page has to say so. */
  place: z.enum(["sprites", "laptop"]),
  /** True until theatre is clean again, which is a little after the drill is done. */
  busy: z.boolean(),
  /** Why the last request wasn't carried out. */
  refusal: z.enum(["in-progress", "round", "limit", "out-of-service"]).nullable(),
  drill: Drill.nullable(),
  /** Every drill so far, the failures included. */
  tally: z.strictObject({ drills: z.number().int(), worse: z.number().int(), putBack: z.number().int(), failed: z.number().int() }),
});
export type DrillReport = z.infer<typeof DrillReport>;
