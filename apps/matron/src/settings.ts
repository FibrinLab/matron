import { readFileSync } from "node:fs";
import { z } from "zod";

/** Where things are on the real ward. Written by the deploy script. Nothing in it is a secret. */
const Settings = z.strictObject({
  /** Connector gateway addresses. The gateway holds the keys. */
  githubGateway: z.url(),
  claudeGateway: z.url(),
  /** Reception's private intake, or null to run without a board. */
  boardIntake: z.url().nullable(),
  /** Theatre's empty state, taken when it was deployed. */
  cleanCheckpoint: z.string().min(1),
});
export type Settings = z.infer<typeof Settings>;

export function readSettings(path: string): Settings {
  const result = Settings.safeParse(JSON.parse(readFileSync(path, "utf8")));
  if (!result.success) throw new Error(`${path} isn't right:\n${z.prettifyError(result.error)}`);
  return result.data;
}
