// What the page is told while three theatres are open (spec section 11).
import { z } from "zod";
import { LETTERS } from "./trio-list.ts";

export const TrioRequest = z.strictObject({ open: z.literal(true) });
export type TrioRequest = z.infer<typeof TrioRequest>;

const letter = z.enum(LETTERS);
const count = z.strictObject({ passed: z.number().int().nonnegative(), total: z.number().int().nonnegative() });
const tests = z.array(z.string().max(300)).max(50);
const time = z.number().int();

export const TrioRoom = z.strictObject({
  letter,
  /** `failed` means this theatre couldn't be opened or finished. It says nothing about the treatment. */
  step: z.enum(["waiting", "copying", "ready", "treating", "judged", "failed"]),
  /** Before treatment, the copy had the same source and the same test results as the original. */
  identical: z.boolean().nullable(),
  /** Measured by Matron, so that anybody can see whether the treatments overlapped. */
  startedAt: time.nullable(),
  finishedAt: time.nullable(),
  after: count.nullable(),
  verdict: z.enum(["better", "worse", "no-change"]).nullable(),
  fixed: tests,
  broken: tests,
  changedLines: z.number().int().nonnegative(),
  /** The copy has been destroyed. */
  discarded: z.boolean(),
});
export type TrioRoom = z.infer<typeof TrioRoom>;

export const Trio = z.strictObject({
  id: z.string().max(60),
  startedAt: time,
  finishedAt: time.nullable(),
  step: z.enum(["baseline", "copying", "treating", "discarding", "done", "failed"]),
  before: count.nullable(),
  rooms: z.array(TrioRoom).length(LETTERS.length),
  chosen: letter.nullable(),
  /** Afterwards, the original still had its first source and no sign of treatment. */
  untouched: z.boolean().nullable(),
});
export type Trio = z.infer<typeof Trio>;

export const TrioReport = z.strictObject({
  place: z.enum(["sprites", "laptop"]),
  busy: z.boolean(),
  refusal: z.enum(["in-progress", "round", "limit", "out-of-service"]).nullable(),
  trio: Trio.nullable(),
});
export type TrioReport = z.infer<typeof TrioReport>;
