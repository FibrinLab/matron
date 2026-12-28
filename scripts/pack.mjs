// Turns a build into the `matron-ward` package: one folder, `release/`, with nothing to install.
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = `${root}dist`;
const release = `${root}release`;
const reception = `${root}apps/reception`;

/** npm leaves `node_modules`, `.gitignore` and nested lockfiles out of a package, so whatever needs them travels as an archive. */
function archive(folder, to) {
  // Without this, a Mac adds a hidden file beside every real one.
  const { status, stderr } = spawnSync("tar", ["-czf", to, "-C", folder, "."], { env: { ...process.env, COPYFILE_DISABLE: "1" }, encoding: "utf8" });
  if (status !== 0) throw new Error(`Couldn't pack ${folder}: ${stderr}`);
}

const scratch = mkdtempSync(join(tmpdir(), "matron-pack-"));
const board = join(scratch, "board");
cpSync(`${reception}/.next/standalone`, board, { recursive: true, verbatimSymlinks: true });
cpSync(`${reception}/.next/static`, `${board}/apps/reception/.next/static`, { recursive: true });
cpSync(`${reception}/public`, `${board}/apps/reception/public`, { recursive: true });
cpSync(`${dist}/intake.mjs`, `${board}/intake.mjs`);
// The image resizer is 19 MB, unused, and only works on the kind of machine that installed it.
for (const unused of ["sharp", "@img"]) rmSync(`${board}/node_modules/${unused}`, { recursive: true, force: true });
// Next.js writes this machine's folder names into its settings. Nobody else needs to know them.
const here = root.replace(/\/$/, "");
for (const file of ["server.js", ".next/required-server-files.json"]) {
  const path = `${board}/apps/reception/${file}`;
  writeFileSync(path, readFileSync(path, "utf8").replaceAll(here, "/matron"));
}
archive(board, `${dist}/reception.tgz`);

const patients = join(scratch, "patients");
cpSync(`${root}patients`, patients, { recursive: true, filter: (path) => !path.endsWith("node_modules") });
archive(patients, `${dist}/patients.tgz`);

/** Everything we pass on, with its licence. */
function notices() {
  const packages = new Set(JSON.parse(readFileSync(`${dist}/bundled.json`, "utf8")));
  for (const name of readdirSync(`${board}/node_modules`).filter((entry) => !entry.startsWith("."))) {
    if (name.startsWith("@")) for (const inner of readdirSync(`${board}/node_modules/${name}`)) packages.add(`${name}/${inner}`);
    else packages.add(name);
  }
  // These are compiled into the board, so they don't show up as folders.
  const visit = (name) => {
    const manifest = `${root}node_modules/${name}/package.json`;
    if (name.startsWith("@matron/") || !existsSync(manifest)) return;
    packages.add(name);
    for (const dependency of Object.keys(JSON.parse(readFileSync(manifest, "utf8")).dependencies ?? {})) if (!packages.has(dependency)) visit(dependency);
  };
  for (const name of Object.keys(JSON.parse(readFileSync(`${reception}/package.json`, "utf8")).dependencies)) visit(name);

  const licenceIn = (dir) => readdirSync(dir).find((file) => /^(licen[cs]e|copying)/i.test(file));
  const sections = [...packages].filter((name) => !name.startsWith("@matron/")).sort().map((name) => {
    const dir = `${root}node_modules/${name}`;
    const { version, license } = JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));
    const file = licenceIn(dir);
    return `${name} ${version} (${license})\n\n${file ? readFileSync(join(dir, file), "utf8").trim() : "No licence file is included in this package."}`;
  });
  const compiled = `${root}node_modules/next/dist/compiled`;
  for (const name of readdirSync(compiled, { recursive: true }).filter((path) => /(^|\/)licen[cs]e[^/]*$/i.test(path)).sort()) {
    sections.push(`next/dist/compiled/${name}\n\n${readFileSync(join(compiled, name), "utf8").trim()}`);
  }
  sections.push(`Comic Neue, the board's heading font\n\n${readFileSync(`${reception}/src/app/fonts/OFL.txt`, "utf8").trim()}`);
  return `Matron includes the following software and fonts.\n\n${sections.join(`\n\n${"-".repeat(72)}\n\n`)}\n`;
}

rmSync(release, { recursive: true, force: true });
mkdirSync(`${release}/docs`, { recursive: true });
for (const file of ["cli.mjs", "matron.mjs", "theatre.mjs", "reception.tgz", "patients.tgz"]) cpSync(`${dist}/${file}`, `${release}/lib/${file}`);
chmodSync(`${release}/lib/cli.mjs`, 0o755);
for (const file of ["LICENSE", "docs/INSTALL.md"]) cpSync(`${root}${file}`, `${release}/${file}`);
cpSync(`${root}apps/cli/README.md`, `${release}/README.md`);
writeFileSync(`${release}/THIRD_PARTY_NOTICES.txt`, notices());
const { version, license } = JSON.parse(readFileSync(`${root}package.json`, "utf8"));
writeFileSync(
  `${release}/package.json`,
  `${JSON.stringify(
    {
      name: "matron-ward",
      version,
      description: "A ward sister for your GitHub repos. She scores them nightly, treats the sickest, and undoes anything that makes them worse.",
      keywords: ["github", "agent", "claude", "fly.io", "sprites", "ci"],
      license,
      homepage: "https://matron.fibrinlab.workers.dev",
      repository: { type: "git", url: "git+https://github.com/FibrinLab/matron.git" },
      bugs: "https://github.com/FibrinLab/matron/issues",
      type: "module",
      bin: { matron: "lib/cli.mjs" },
      files: ["lib", "docs", "THIRD_PARTY_NOTICES.txt"],
      engines: { node: ">=24" },
    },
    null,
    2,
  )}\n`,
);
rmSync(scratch, { recursive: true, force: true });
console.log(`packed ${relative(process.cwd(), release) || "."}/ as matron-ward ${version}`);
