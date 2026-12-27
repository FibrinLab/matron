// Bundles each service into one self-contained file: dist/<service>.mjs.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
rmSync(`${root}dist`, { recursive: true, force: true });

// Reception's public site is built by Next.js. Only its intake is bundled here.
const services = {
  matron: "apps/matron/src/main.ts",
  theatre: "apps/theatre/src/main.ts",
  intake: "apps/reception/src/intake/main.ts",
  // The `matron` command people install. It carries the other three with it.
  cli: "apps/cli/src/main.ts",
};
const { version } = JSON.parse(readFileSync(`${root}package.json`, "utf8"));
const bundled = new Set();
for (const [name, entry] of Object.entries(services)) {
  const { metafile } = await build({
    entryPoints: [root + entry],
    outfile: `${root}dist/${name}.mjs`,
    bundle: true,
    platform: "node",
    target: "node24",
    format: "esm",
    // Some CommonJS dependencies call require() on Node built-ins.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    define: { "process.env.MATRON_VERSION": JSON.stringify(version) },
    metafile: true,
  });
  for (const input of Object.keys(metafile.inputs)) {
    const from = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input)?.[1];
    if (from) bundled.add(from);
  }
  console.log(`built dist/${name}.mjs`);
}
// For the licence notices in scripts/pack.mjs.
writeFileSync(`${root}dist/bundled.json`, JSON.stringify([...bundled]));
