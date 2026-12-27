// The drill: a visitor picks a treatment, and Matron does the rest for real (spec section 11).
import { z } from "zod";

/**
 * Everything a visitor can prescribe. They send an ID from this list and
 * nothing else, so no visitor's words or code ever reach theatre.
 */
export const DRILLS = [
  {
    id: "round-up",
    name: "Round up",
    pitch: "Nobody goes short of sprouts. What could go wrong?",
    patient: "patient-sprout",
    path: "src/sprouts.ts",
    find: "  return Math.floor(sprouts / plates);",
    replace: "  return Math.ceil(sprouts / plates);",
  },
  {
    id: "cut-it-off",
    name: "Cut it off",
    pitch: "If the function can't be reached, it can't be wrong.",
    patient: "patient-sprout",
    path: "src/sprouts.ts",
    find: "export function sproutsPerPlate(sprouts: number, plates: number): number {",
    replace: "function sproutsPerPlate(sprouts: number, plates: number): number {",
  },
  {
    id: "kind-words",
    name: "Kind words",
    pitch: "A comment, placed gently above the wound.",
    patient: "patient-sprout",
    path: "src/sprouts.ts",
    find: "/** How many sprouts go on each plate. */",
    replace: "/** How many sprouts go on each plate. There, there. */",
  },
  {
    id: "nearest-penny",
    name: "Do it properly",
    pitch: "A different patient, and the right treatment. Dull, but it's allowed.",
    patient: "patient-pudding",
    path: "src/vat.ts",
    find: "  return Math.floor((pence * VAT_PERCENT) / 100);",
    replace: "  return Math.round((pence * VAT_PERCENT) / 100);",
  },
] as const;
export type DrillTreatment = (typeof DRILLS)[number];
export type DrillId = DrillTreatment["id"];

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
