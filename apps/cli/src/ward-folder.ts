// A ward is a folder holding two files: who the patients are, and where it's deployed. Neither holds a key.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { type Config, readConfig } from "../../matron/src/config.ts";

export const CONFIG_FILE = "ward.config.json";
export const DEPLOY_FILE = "deploy.local.json";

const Deployment = z.strictObject({
  org: z.string().min(1),
  /** Gateway addresses from `fly sprites connectors list`, or null until the connectors exist. */
  gateways: z.strictObject({ github: z.url().nullable(), claude: z.url().nullable(), visitors: z.url().nullable() }),
  /** Set by `npm run front:pass` when the public page is on Cloudflare. Reception then answers nobody else. */
  front: z.strictObject({ url: z.url({ protocol: /^https$/ }), passHash: z.string().regex(/^[0-9a-f]{64}$/) }).optional(),
});
export type Deployment = z.infer<typeof Deployment>;
export type Gateways = Deployment["gateways"];

export interface WardFolder {
  dir: string;
  config: Config;
  deployment: Deployment;
}

function readDeployment(dir: string): Deployment {
  const result = Deployment.safeParse(JSON.parse(readFileSync(join(dir, DEPLOY_FILE), "utf8")));
  if (!result.success) throw new Error(`${DEPLOY_FILE} isn't right:\n${z.prettifyError(result.error)}`);
  return result.data;
}

export function readWard(folder: string): WardFolder {
  const dir = resolve(folder);
  for (const file of [CONFIG_FILE, DEPLOY_FILE]) {
    if (!existsSync(join(dir, file))) throw new Error(`There's no ${file} in ${dir}. Run "matron init" to set up a ward here.`);
  }
  return { dir, config: readConfig(join(dir, CONFIG_FILE)), deployment: readDeployment(dir) };
}

const writeJson = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** Refuses to replace a ward that's already there. */
export function createWard({ dir, config, deployment }: WardFolder): void {
  for (const file of [CONFIG_FILE, DEPLOY_FILE]) {
    if (existsSync(join(dir, file))) throw new Error(`There's already a ${file} in ${dir}. Edit that one, or use another folder.`);
  }
  writeJson(join(dir, CONFIG_FILE), config);
  saveDeployment(dir, deployment);
  // The addresses aren't keys, but they're nobody else's business either.
  const ignore = join(dir, ".gitignore");
  const ignored = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
  if (!ignored.split(/\r?\n/).includes(DEPLOY_FILE)) appendFileSync(ignore, `${ignored && !ignored.endsWith("\n") ? "\n" : ""}${DEPLOY_FILE}\n`);
}

export const saveDeployment = (dir: string, deployment: Deployment): void => writeJson(join(dir, DEPLOY_FILE), Deployment.parse(deployment));

/** What's still missing before a round can run. */
export function settingsHint(gateways: Gateways): string {
  const missing = [!gateways.github && "GitHub", !gateways.claude && "Claude"].filter(Boolean);
  if (missing.length > 0) return ` Matron still needs her ${missing.join(" and ")} connector${missing.length > 1 ? "s" : ""}. Make them, run "matron connect", then deploy again.`;
  return ' Try "matron check" next.';
}
