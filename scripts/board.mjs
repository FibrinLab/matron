// Runs Reception on this machine: the public site on 8080 and Matron's private door on 8081.
//
//   npm run board                 start the board, showing the last local round
//   npm run demo                  start the board, then walk a fresh round slowly enough to watch
//   Either with -- --port 9000    if 8080 is taken. The two ports above it are used too
import { spawn } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { build: { type: "boolean" }, demo: { type: "boolean" }, port: { type: "string", default: "8080" } } });
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65_533) {
  console.error("--port has to be a number from 1 to 65533, because the two ports above it are used too.");
  process.exit(1);
}
const root = fileURLToPath(new URL("..", import.meta.url));
const reception = `${root}apps/reception`;
const env = {
  ...process.env,
  RECEPTION_DATA: `${root}.ward/reception`,
  PORT: String(port),
  INTAKE_PORT: String(port + 1),
  BOARD_INTAKE_URL: `http://127.0.0.1:${port + 1}`,
  DRILL_PORT: String(port + 2),
  HOSTNAME: "127.0.0.1",
  NEXT_TELEMETRY_DISABLED: "1",
  DRILL_URL: `http://127.0.0.1:${port + 2}`,
};
const next = `${root}node_modules/next/dist/bin/next`;
// The same self-contained server that gets deployed. The build leaves it to us to put the static files beside it.
const standalone = `${reception}/.next/standalone/apps/reception`;
const run = (args, cwd = root) => spawn(process.execPath, args, { cwd, env, stdio: "inherit" });
const finished = (child) => new Promise((resolve) => child.once("exit", resolve));

if (!existsSync(`${reception}/.next/BUILD_ID`) || values.build) {
  if ((await finished(run([next, "build"], reception))) !== 0) process.exit(1);
}
cpSync(`${reception}/.next/static`, `${standalone}/.next/static`, { recursive: true });
cpSync(`${reception}/public`, `${standalone}/public`, { recursive: true });
const children = [run(["apps/reception/src/intake/main.ts"]), run(["apps/matron/src/local/drills-main.ts"]), run(["server.js"], standalone)];
const stop = () => children.forEach((child) => child.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
children.forEach((child) => child.once("exit", stop));

for (let tries = 0; tries < 60; tries++) {
  if (await fetch(`http://127.0.0.1:${port}/api/board`).then((response) => response.ok, () => false)) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
console.log(`\n  The ward board: http://localhost:${port}\n`);
const round = "apps/matron/src/local/main.ts";
await finished(run(values.demo ? [round, "--reset", "--slow"] : [round]));
