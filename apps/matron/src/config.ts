import { readFileSync } from "node:fs";
import { z } from "zod";
import type { Memory } from "./memory.ts";
import type { WardPatient } from "./ward.ts";

export const Config = z.strictObject({
  timezone: z.string(),
  operationsPerRound: z.number().int().positive(),
  tokensPerRound: z.number().int().positive(),
  models: z.strictObject({ treatment: z.string(), voice: z.string() }),
  /** Only the first is used. */
  theatres: z.array(z.string()).min(1),
  /** With 3, a difficult patient is copied and treated three ways at once. Fly.io's Free plan has no room for the copies. */
  theatresAtOnce: z.literal([1, 3]).default(1),
  owner: z.string(),
  patients: z
    .array(
      z.strictObject({
        bed: z.number().int().positive(),
        repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
        defaultBranch: z.string(),
        ciWorkflow: z.string(),
        status: z.enum(["active", "dormant", "discharged"]),
        public: z.boolean(),
      }),
    )
    .min(1)
    .refine((patients) => new Set(patients.map(({ bed }) => bed)).size === patients.length, "Two patients can't share a bed"),
});
export type Config = z.infer<typeof Config>;

export function readConfig(path: string): Config {
  const result = Config.safeParse(JSON.parse(readFileSync(path, "utf8")));
  if (!result.success) throw new Error(`${path} isn't right:\n${z.prettifyError(result.error)}`);
  return result.data;
}

/** Registers the configured patients, in bed order. */
export const admitToWard = (memory: Memory, config: Config): WardPatient[] =>
  config.patients
    .toSorted((a, b) => a.bed - b.bed)
    .map(({ bed, repo, status, public: isPublic, defaultBranch, ciWorkflow }) => ({
      ...memory.savePatient({ bed, repo, status, public: isPublic }),
      defaultBranch,
      ciWorkflow,
    }));
