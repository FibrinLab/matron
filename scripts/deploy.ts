// The packaged `matron deploy`, run from the repo with a fresh build. See apps/cli.
//
//   npm run deploy -- --dry-run
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const flags = process.argv.slice(2).filter((flag) => flag !== "--skip-build");
const run = (command: string, args: string[]) => spawnSync(command, args, { cwd: root, stdio: "inherit" }).status ?? 1;

const build = !flags.includes("--dry-run") && !process.argv.includes("--skip-build");
process.exitCode = (build && run("npm", ["run", "build"])) || run(process.execPath, ["apps/cli/src/main.ts", "deploy", ...flags]);
