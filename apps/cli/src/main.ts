#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { demo } from "./demo.ts";
import { HOME, MATRON, deploy } from "./deploy.ts";
import { doctor } from "./doctor.ts";
import { init } from "./init.ts";
import { readWard, saveDeployment, settingsHint } from "./ward-folder.ts";

const USAGE = `Matron looks after your GitHub repos while you sleep. She's disappointed in you already.

Usage: matron <command>

  demo                    watch a rehearsed night round. No accounts needed
      --port 8080           where to put the board (the port above it is used too)
      --fast                don't pause between steps
      --exit                stop when the round is over

  init [folder]           set up a ward for your own repos
      --repo owner/name     a public repo to look after. Repeat for more
      --org name            your Fly.io organisation
  doctor                  check what's ready and what isn't. Changes nothing
  connect                 save your connectors' gateway addresses
      --github URL  --claude URL  --visitors URL
  deploy                  create or update the three Sprites
      --dry-run             print the commands instead
      --public              open the board to the internet
      --schedule            run a round every night at 03:00
      --reception           only update the board
  check                   try every connection from Matron's own Sprite
  round                   run tonight's round now, or resume it
      --fresh               run another one today
  trial <patient>         operate on a demo patient over and over, to count how often
                          harm is caught and undone. Uses real Claude, never GitHub
      --times 10            how many operations

Every command but demo and init works on the ward in this folder, or in --dir.`;

const { values, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
        dir: { type: "string", default: "." },
        port: { type: "string", default: "8080" },
        fast: { type: "boolean", default: false },
        exit: { type: "boolean", default: false },
        repo: { type: "string", multiple: true, default: [] },
        org: { type: "string" },
        github: { type: "string" },
        claude: { type: "string" },
        visitors: { type: "string" },
        "dry-run": { type: "boolean", default: false },
        public: { type: "boolean", default: false },
        schedule: { type: "boolean", default: false },
        reception: { type: "boolean", default: false },
        fresh: { type: "boolean", default: false },
        times: { type: "string", default: "10" },
      },
    });
  } catch (error) {
    console.error(`${(error as Error).message}\nRun "matron --help" to see what I do.`);
    process.exit(2);
  }
})();

/** Runs Matron's own program on her Sprite, with its output here. */
function onTheWard(...command: string[]): number {
  const { org } = readWard(values.dir).deployment;
  const args = ["sprites", "exec", "-o", org, "-s", MATRON, "--no-stdin", "--no-port-forward", "--", "bash", "-lc", `node ${HOME}/matron/matron.mjs ${command.join(" ")}`];
  const { status, error } = spawnSync(process.env.FLY ?? "fly", args, { stdio: "inherit" });
  if (error) throw new Error("fly isn't installed. See https://fly.io/docs/flyctl/install/", { cause: error });
  return status ?? 1;
}

function connect(): void {
  const { dir, deployment } = readWard(values.dir);
  const given = Object.fromEntries((["github", "claude", "visitors"] as const).flatMap((name) => (values[name] ? [[name, values[name]]] : [])));
  if (Object.keys(given).length === 0) throw new Error("Give me at least one of --github, --claude and --visitors. The addresses are in: fly sprites connectors list");
  for (const [name, address] of Object.entries(given)) {
    // Somebody will paste a key here sooner or later. It mustn't be written down.
    if (!/^https?:\/\/[^\s@]+\/gateway\/[^\s@]+$/.test(address)) throw new Error(`--${name} has to be a connector's gateway address, with /gateway/ in it. Never give me a key. Nothing was saved.`);
  }
  const gateways = { ...deployment.gateways, ...given };
  saveDeployment(dir, { ...deployment, gateways });
  console.log(`Saved.${gateways.github && gateways.claude ? ' Now run "matron deploy" again.' : settingsHint(gateways)}`);
}

const [command, folder] = positionals;
try {
  if (values.version) console.log(process.env.MATRON_VERSION ?? "development");
  else if (values.help || !command) console.log(USAGE);
  else if (command === "demo") await demo({ port: Number(values.port), fast: values.fast, exit: values.exit });
  else if (command === "init") await init({ dir: folder ?? values.dir, repos: values.repo, org: values.org });
  else if (command === "doctor") process.exitCode = (await doctor(values.dir)) ? 0 : 1;
  else if (command === "connect") connect();
  else if (command === "deploy") {
    deploy(readWard(values.dir), { public: values.public, schedule: values.schedule, receptionOnly: values.reception, dryRun: values["dry-run"] });
  } else if (command === "check") process.exitCode = onTheWard("check");
  else if (command === "trial") {
    // These go into a shell on her Sprite.
    if (!/^patient-[a-z]+$/.test(folder ?? "") || !/^\d+$/.test(values.times)) throw new Error("Name a demo patient, such as: matron trial patient-sprout --times 10");
    process.exitCode = onTheWard("trial", folder!, "--times", values.times);
  } else if (command === "round") process.exitCode = onTheWard("round", ...(values.fresh ? ["--fresh"] : []));
  else {
    console.error(`I don't do "${command}". Run "matron --help" to see what I do.`);
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`\n${(error as Error).message}`);
  process.exit(1);
}
