// Bundles each service into one self-contained file: dist/<app>.mjs.
import { existsSync, readdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
rmSync(`${root}dist`, { recursive: true, force: true });

const apps = readdirSync(`${root}apps`).filter((app) => existsSync(`${root}apps/${app}/src/main.ts`));
for (const app of apps) {
  await build({
    entryPoints: [`${root}apps/${app}/src/main.ts`],
    outfile: `${root}dist/${app}.mjs`,
    bundle: true,
    platform: "node",
    target: "node24",
    format: "esm",
    // Some CommonJS dependencies call require() on Node built-ins.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  });
  console.log(`built dist/${app}.mjs`);
}
