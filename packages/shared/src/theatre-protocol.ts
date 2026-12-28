// What Matron and theatre say to each other (spec section 7).
import { z } from "zod";
import type { SuiteRun } from "./results.ts";

export const SOURCE_LIMITS = { files: 500, bytes: 5_000_000 };

export const AdmissionRequest = z.strictObject({
  id: z.string().min(1).max(100),
  repo: z.string().min(1).max(200),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  files: z
    .array(
      z.strictObject({
        path: z.string(),
        mode: z.enum(["100644", "100755", "120000"]),
        encoding: z.enum(["utf-8", "base64"]),
        content: z.string(),
      }),
    )
    .min(1)
    .max(SOURCE_LIMITS.files),
});
export type AdmissionRequest = z.infer<typeof AdmissionRequest>;

const testTimeoutMs = z.number().int().positive().max(600_000);

export const JobRequest = z.discriminatedUnion("kind", [
  /** Install, then run the tests twice. */
  z.strictObject({ kind: z.literal("baseline"), testTimeoutMs }),
  /** Leave the contamination marker, apply the patched files, then run the tests once. */
  z.strictObject({
    kind: z.literal("treat"),
    testTimeoutMs,
    files: z.array(z.strictObject({ path: z.string(), content: z.string(), mode: z.enum(["100644", "100755"]) })).min(1),
  }),
  /** Run the tests once. */
  z.strictObject({ kind: z.literal("verify"), testTimeoutMs }),
]);
export type JobRequest = z.infer<typeof JobRequest>;

export type Job =
  | { id: string; status: "running" }
  | { id: string; status: "done"; runs: SuiteRun[] }
  | { id: string; status: "failed"; error: string };

export interface TheatreHealth {
  state: "idle" | "busy";
  /** New every time theatre starts, so a change proves that it restarted. */
  processId: string;
  admission: { id: string; repo: string; commit: string } | null;
  /** Worked out from the disk on every call, never remembered. */
  sourceHash: string | null;
  /** True once a treatment has touched this disk. */
  contaminated: boolean;
}

/**
 * The machine theatre runs on, as Matron sees it. Checkpoints belong to the
 * platform and not to theatre, so theatre has no say in its own rollback.
 */
export interface TheatreHost {
  name: string;
  url(): string;
  checkpoint(name: string): Promise<void>;
  /** Asks for a restore. It may return before theatre is back. */
  restore(name: string): Promise<void>;
}

/** A host that can also open copies of itself. Each copy is a machine of its own. */
export interface ForkingHost extends TheatreHost {
  /** Opens a new theatre from one of this theatre's checkpoints. It may return before the copy is awake. */
  fork(checkpoint: string, name: string): Promise<TheatreHost>;
  /** Destroys a copy, whether or not it's still there. Refuses to destroy anything that isn't a copy of this theatre. */
  discard(name: string): Promise<void>;
}
