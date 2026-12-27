// Everything the public board is ever told (spec section 11).
import { z } from "zod";

const text = (max: number) => z.string().max(max);
const url = z.url({ protocol: /^https$/ }).max(500);

const PublicBed = z.strictObject({
  private: z.literal(false),
  bed: z.number().int().positive(),
  repo: text(200),
  status: z.enum(["stable", "unwell", "deteriorating", "critical", "obs overdue", "waiting"]),
  total: z.number().int().nullable(),
  trend: z.enum(["rising", "falling", "steady"]).nullable(),
  findings: z.array(text(50)).max(10),
  monitored: z.boolean(),
  lastKnown: z.strictObject({ total: z.number().int(), hoursAgo: z.number().int() }).nullable(),
  /** Recent builds, oldest first. */
  ecg: z.array(z.enum(["passed", "failed"])).max(20),
  /** In Matron's voice. */
  note: text(300),
  link: z.strictObject({ kind: z.enum(["pull", "bleep"]), url }).nullable(),
  operation: z
    .strictObject({
      state: z.enum(["ADMITTED", "BASELINED", "DIAGNOSED", "TREATED", "CLOSED"]),
      outcome: z.enum(["RECOVERED", "REVERSED", "REFERRED", "NOT_REPRODUCED", "ABANDONED"]).nullable(),
      attempts: z
        .array(
          z.strictObject({
            diagnosis: text(600),
            verdict: z.enum(["better", "worse", "no-change"]).nullable(),
            before: z.strictObject({ passed: z.number().int(), total: z.number().int() }).nullable(),
            after: z.strictObject({ passed: z.number().int(), total: z.number().int() }).nullable(),
          }),
        )
        .max(5),
      reversal: z
        .strictObject({ restarted: z.boolean(), markerGone: z.boolean(), sourceMatches: z.boolean(), testsMatch: z.boolean() })
        .nullable(),
    })
    .nullable(),
});

/** A private patient has a bed and a status. That's all anyone gets. */
const PrivateBed = z.strictObject({ private: z.literal(true), bed: PublicBed.shape.bed, status: PublicBed.shape.status });

export const BoardSnapshot = z.strictObject({
  /** `rehearsal` means a local round: GitHub is a stand-in and the treatments are scripted. */
  mode: z.enum(["live", "rehearsal"]),
  updatedAt: z.number().int(),
  round: z.strictObject({ id: text(20), status: z.enum(["running", "finished", "stopped"]), startedAt: z.number().int() }).nullable(),
  theatre: z.strictObject({
    light: z.enum(["IN USE", "RESTORING", "VACANT", "OUT OF SERVICE"]),
    bed: z.number().int().nullable(),
  }),
  beds: z.array(z.discriminatedUnion("private", [PublicBed, PrivateBed])).max(50),
  handover: z
    .strictObject({
      roundId: text(20),
      entries: z
        .array(
          z.strictObject({
            bed: z.number().int(),
            lines: z.array(z.strictObject({ heading: text(30), text: text(2000) })).max(6),
            remark: text(300),
          }),
        )
        .max(50),
    })
    .nullable(),
});
export type BoardSnapshot = z.infer<typeof BoardSnapshot>;
export type BoardBed = BoardSnapshot["beds"][number];
export type PublicBed = Extract<BoardBed, { private: false }>;
