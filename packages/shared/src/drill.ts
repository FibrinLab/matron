// The drill: a visitor picks a treatment, and Matron does the rest for real (spec section 11).
import { z } from "zod";
import { DRILLS, type DrillId, OWN } from "./drill-list.ts";
import { FORMULA_LIMITS, readFormula } from "./formula.ts";

const listed = z.enum(DRILLS.map(({ id }) => id) as [DrillId, ...DrillId[]]);
export const DrillRequest = z.union([
  z.strictObject({ treatment: listed }),
  z.strictObject({
    treatment: z.literal(OWN.id),
    formula: z.string().max(FORMULA_LIMITS.chars).refine((text) => readFormula(text, OWN.variable).ok, "That isn't a sum"),
  }),
]);
export type DrillRequest = z.infer<typeof DrillRequest>;
/** In bytes. */
export const DRILL_REQUEST_LIMIT = 200;

const count = z.strictObject({ passed: z.number().int().nonnegative(), total: z.number().int().nonnegative() });
const tests = z.array(z.string().max(300)).max(50);

export const Drill = z.strictObject({
  id: z.string().max(60),
  treatment: z.union([listed, z.literal(OWN.id)]),
  /** A visitor's own sum, as it was written back. */
  formula: z.string().max(400).nullable().default(null),
  /** She called it better, and it's still wrong. This is the first price where it shows. */
  slipped: z.strictObject({ pence: z.number().int(), charged: z.number().nullable(), right: z.number().int() }).nullable().default(null),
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
  tally: z.strictObject({ drills: z.number().int(), worse: z.number().int(), putBack: z.number().int(), failed: z.number().int(), slipped: z.number().int().default(0) }),
});
export type DrillReport = z.infer<typeof DrillReport>;
