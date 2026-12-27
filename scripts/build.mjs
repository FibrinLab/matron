// Bundles each service into one self-contained file: dist/<service>.mjs.
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
rmSync(`${root}dist`, { recursive: true, force: true });

// Reception's public site is built by Next.js. Only its intake is bundled here.
const services = {
  matron: "apps/matron/src/main.ts",
  theatre: "apps/theatre/src/main.ts",
  intake: "apps/reception/src/intake/main.ts",
};
for (const [name, entry] of Object.entries(services)) {
  await build({
    entryPoints: [root + entry],
    outfile: `${root}dist/${name}.mjs`,
    bundle: true,
    platform: "node",
    target: "node24",
    format: "esm",
    // Some CommonJS dependencies call require() on Node built-ins.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  });
  console.log(`built dist/${name}.mjs`);
}
