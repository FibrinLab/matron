// Creates the three Sprites and puts the ward on them. Running it again only updates what it made.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allowedPaths } from "@matron/shared";
import { assetsDir } from "./assets.ts";
import { type WardFolder, settingsHint } from "./ward-folder.ts";

export interface DeployFlags {
  /** Open Reception's page to the internet. */
  public: boolean;
  /** Run a round every night at 03:00. */
  schedule: boolean;
  /** Leave Matron, theatre and the connectors alone. */
  receptionOnly: boolean;
  /** Print the commands instead. */
  dryRun: boolean;
}

export const MATRON = "matron";
export const HOME = "/home/sprite";

export function deploy({ dir, config, deployment: { org, gateways, front } }: WardFolder, flags: DeployFlags): void {
  const THEATRE = config.theatres[0]!;
  const RECEPTION = "reception";

  /** Spend limits are in dollars a month. Reaching one stops that Sprite. */
  const SPRITES = [
    { name: MATRON, label: "ward-supervisor", cpus: 1, ramGb: 2, idle: "1m", limit: "1.50" },
    // Theatre waits while Claude thinks, and shouldn't fall asleep on the table.
    { name: THEATRE, label: "theatre", cpus: 2, ramGb: 4, idle: "5m", limit: "1.50" },
    { name: RECEPTION, label: "front-desk", cpus: 1, ramGb: 1, idle: "1m", limit: "1.50" },
  ];
  const WARD = "ward-supervisor";
  const GRANTS = [
    { id: "ward-to-theatre", service: "theatre", from: WARD, to: "theatre", why: "Matron runs operations" },
    { id: "ward-checkpoints", service: "sprite.checkpoint", from: WARD, to: "theatre", why: "Matron takes the baseline checkpoint" },
    { id: "ward-restores", service: "sprite.restore", from: WARD, to: "theatre", why: "Matron puts theatre back" },
    { id: "ward-to-board", service: "intake", from: WARD, to: "front-desk", why: "Matron updates the board" },
    // A copy has theatre's label, so the three grants above cover it as well.
    ...(config.theatresAtOnce === 3
      ? [
          { id: "ward-copies-theatre", service: "sprite.fork", from: WARD, to: "theatre", why: "Matron opens copies of theatre" },
          { id: "ward-discards-copies", service: "sprite.destroy", from: WARD, to: "theatre", why: "Matron destroys the copies" },
        ]
      : []),
    // The only way in from the public side. The service takes the name of a drill, a visitor's sum or a request for three theatres, and nothing else.
    { id: "desk-to-drills", service: "drills", from: "front-desk", to: WARD, why: "Visitors start a drill" },
  ];
  const NO_INTERNET = { rules: [{ domain: "*", action: "deny" }] };
  const NPM_ONLY = { rules: [{ domain: "registry.npmjs.org", action: "allow", methods: ["GET", "HEAD"] }] };

  const scratch = mkdtempSync(join(tmpdir(), "matron-deploy-"));

  interface Ran {
    ok: boolean;
    out: string;
    err: string;
  }
  function attempt(args: string[]): Ran {
    if (flags.dryRun) {
      console.log(`  fly sprites ${args.join(" ")}`);
      return { ok: true, out: "", err: "" };
    }
    const { status, stdout, stderr, error } = spawnSync(process.env.FLY ?? "fly", ["sprites", ...args], { encoding: "utf8", maxBuffer: 50_000_000 });
    if (error) throw new Error("fly isn't installed. See https://fly.io/docs/flyctl/install/", { cause: error });
    return { ok: status === 0, out: stdout, err: stderr };
  }
  function fly(...args: string[]): string {
    const { ok, out, err } = attempt(args);
    if (!ok) throw new Error(`fly sprites ${args.slice(0, 3).join(" ")} failed:\n${err.trim() || out.trim()}`);
    return out;
  }
  /** Runs a script inside a Sprite. */
  const inside = (sprite: string, script: string) => fly("exec", "-o", org, "-s", sprite, "--no-stdin", "--no-port-forward", "--", "bash", "-lc", `set -euo pipefail\n${script}`).trim();
  const push = (sprite: string, from: string, to: string) => fly("file", "push", "-o", org, "-s", sprite, "-p", from, to);
  const write = (name: string, value: unknown) => {
    const path = join(scratch, name);
    writeFileSync(path, JSON.stringify(value, null, 2));
    return path;
  };
  const step = (what: string) => console.log(`\n${what}`);

  function createSprites(): void {
    step("Sprites, labels, limits and grants");
    for (const { name, label, cpus, ramGb, idle, limit } of SPRITES) {
      const found = attempt(["info", "-o", org, "-s", name, "--json"]);
      if (flags.dryRun || !found.ok) {
        if (!flags.dryRun && !/not found|does not exist|no such/i.test(found.err + found.out)) throw new Error(`Can't tell whether ${name} exists:\n${found.err}`);
        fly("create", name, "-o", org, "--skip-console", "--label", label, "--max-cpus", String(cpus), "--max-ram-gb", String(ramGb), "--idle-timeout", idle);
        if (!flags.dryRun) console.log(`  created ${name}`);
      } else if (!found.out.includes(`"${label}"`)) {
        throw new Error(`There is already a Sprite called ${name} without the ${label} label, so it may be someone else's. Nothing was changed on it.`);
      }
      fly("spend-limit", "set", "-o", org, name, limit);
    }
    const grants = fly("grants", "list", "-o", org, "--json");
    for (const { id, service, from, to, why } of GRANTS) {
      if (grants.includes(`"${id}"`)) continue;
      fly("grants", "create", id, "-o", org, "--service", service, "--source-label", from, "--target-label", to, "--description", why);
      if (!flags.dryRun) console.log(`  granted ${service}`);
    }
  }

  const setPolicy = (sprite: string, name: string, policy: unknown) =>
    fly("network-policy", "set", sprite, "-o", org, "--yes", "--file", write(`${name}.json`, policy));

  function register(sprite: string, service: string, port: number, env: Record<string, string>, command: string[]): void {
    const variables = Object.entries(env).flatMap(([name, value]) => ["--env", `${name}=${value}`]);
    fly("services", "register", sprite, service, "-o", org, "--port", String(port), ...variables, "--", ...command);
  }

  /** Where Node lives in the image, since a service doesn't get a login shell's PATH. */
  const nodeIn = (sprite: string) => (flags.dryRun ? "/usr/bin/node" : inside(sprite, "node -p 'require(\"fs\").realpathSync(process.execPath)'"));

  /** Returns the clean checkpoint's ID. It's named after what's in it, so the same theatre is never set up twice. */
  function deployTheatre(): string {
    step("Theatre");
    const setup = `
command -v bwrap >/dev/null || { sudo apt-get update -qq; sudo apt-get install -y -qq bubblewrap >/dev/null; }
id patient >/dev/null 2>&1 || sudo useradd --system --no-create-home --shell /usr/sbin/nologin patient
sudo mkdir -p /srv/theatre
sudo chown "$(id -u)" /srv/theatre
rm -rf /srv/theatre/data
mkdir /srv/theatre/data`;
    const program = `${assetsDir}theatre.mjs`;
    const clean = `clean-${createHash("sha256").update(setup).update(flags.dryRun ? "" : readFileSync(program)).digest("hex").slice(0, 12)}`;
    if (fly("checkpoint", "list", "-o", org, "-s", THEATRE, "--json").includes(clean)) {
      console.log("  already up to date");
      return clean;
    }
    inside(THEATRE, setup);
    push(THEATRE, program, "/srv/theatre/theatre.mjs");
    const node = nodeIn(THEATRE);
    const env = {
      PATH: `${node.slice(0, node.lastIndexOf("/"))}:/usr/local/bin:/usr/bin:/bin`,
      THEATRE_ROOT: "/srv/theatre/data",
      THEATRE_SANDBOX_USER: "patient",
      HOST: "0.0.0.0",
      PORT: "8080",
    };
    // The first rule restarts the Sprite, so it goes on before the checkpoint and not after.
    setPolicy(THEATRE, "npm-only", NPM_ONLY);
    // A service doesn't get the login shell's settings, and without this one npm refuses every download.
    const certificate = flags.dryRun ? "" : inside(THEATRE, 'printf %s "${NODE_EXTRA_CA_CERTS:-}"');
    register(THEATRE, "theatre", 8080, certificate ? { ...env, NODE_EXTRA_CA_CERTS: certificate } : env, [node, "/srv/theatre/theatre.mjs"]);
    // Registering the same command doesn't restart it, and the program may be new.
    fly("services", "restart", THEATRE, "theatre", "-o", org);
    // No `exit` here: it runs the login shell's logout file, which fails under `set -e`.
    inside(THEATRE, "for i in $(seq 30); do curl -sf http://127.0.0.1:8080/health >/dev/null && break; sleep 1; done; curl -sf http://127.0.0.1:8080/health");
    // Matron takes it through her own grant, which is the only way to choose the ID.
    inside(MATRON, `sprite-env sprite checkpoint ${THEATRE} ${clean}`);
    if (!flags.dryRun) console.log(`  checkpoint ${clean}`);
    return clean;
  }

  function deployReception(): void {
    step("Reception");
    push(RECEPTION, `${assetsDir}reception.tgz`, `${HOME}/reception.tgz`);
    inside(RECEPTION, `cd ${HOME}; rm -rf next old; mkdir -p next data; tar -xzf reception.tgz -C next; if [ -d site ]; then mv site old; fi; mv next site; rm -rf old reception.tgz`);
    setPolicy(RECEPTION, "no-internet", NO_INTERNET);
    const node = nodeIn(RECEPTION);
    const shared = { RECEPTION_DATA: `${HOME}/data`, NODE_ENV: "production" };
    register(RECEPTION, "intake", 8081, { ...shared, INTAKE_PORT: "8081", HOST: "0.0.0.0" }, [node, `${HOME}/site/intake.mjs`]);
    // Reception has no GitHub access. It's given the address so that visitors can watch it being refused.
    const site = {
      ...shared,
      PORT: "8080",
      HOSTNAME: "0.0.0.0",
      HIDDEN_NAMES: org,
      DRILL_URL: `http://drills--${MATRON}.sprite.internal`,
      ...(gateways.visitors ? { CLAUDE_GATEWAY_URL: gateways.visitors } : {}),
      ...(gateways.github ? { GITHUB_GATEWAY_URL: gateways.github } : {}),
      // The pass proves that a request came through Cloudflare, so its word on who's visiting can be trusted.
      ...(front ? { FRONT_URL: front.url, FRONT_DOOR_HASH: front.passHash, VISITOR_ADDRESS_HEADER: "x-visitor" } : {}),
    };
    register(RECEPTION, "http", 8080, site, [node, `${HOME}/site/apps/reception/server.js`]);
    // Registering the same command doesn't restart it, and there may be new files.
    for (const service of ["intake", "http"]) fly("services", "restart", RECEPTION, service, "-o", org);
    // Her address is about to open, so the lock is tried from inside first.
    if (front) {
      const locked = inside(RECEPTION, `for i in $(seq 30); do code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/api/board || true); if [ "$code" != 000 ]; then break; fi; sleep 1; done; echo "$code"`);
      if (!flags.dryRun && !/(^|\n)403$/.test(locked)) throw new Error(`Reception should refuse anyone without the pass, but she answered ${locked}. Her address wasn't changed`);
    }
    if (flags.public) fly("config", "update", RECEPTION, "-o", org, "--url-auth", "public", "--private-service", "intake");
    if (!flags.dryRun) console.log(`  ${fly("url", RECEPTION, "-o", org).trim()}`);
  }

  /** Each connector denies every Sprite until it's told otherwise. */
  function limitConnectors(): void {
    step("Connectors");
    const rules: [string, string | null, object][] = [
      ["GitHub", gateways.github, { sprite_labels: ["ward-supervisor"], allowed_endpoints: config.patients.flatMap(({ repo }) => allowedPaths(repo)) }],
      ["Claude for the ward", gateways.claude, { sprite_labels: ["ward-supervisor"] }],
      ["Claude for visitors", gateways.visitors, { sprite_labels: ["front-desk"] }],
    ];
    for (const [name, gateway, access_policy] of rules) {
      if (!gateway) {
        console.log(`  ${name}: not connected yet`);
        continue;
      }
      const id = new URL(gateway).pathname.split("/").filter(Boolean).at(-1)!;
      fly("api", "-o", org, `/v1/oauth/connections/${id}`, "-X", "PUT", "-H", "content-type: application/json", "-d", JSON.stringify({ access_policy }));
      if (!flags.dryRun) console.log(`  ${name}: limited`);
    }
  }

  function deployMatron(cleanCheckpoint: string): void {
    step("Matron");
    // Uploading into a folder that isn't there yet makes one that belongs to root, and she keeps her memory in this one.
    inside(MATRON, `sudo mkdir -p ${HOME}/matron; sudo chown -R "$(id -u):$(id -g)" ${HOME}/matron`);
    push(MATRON, `${assetsDir}matron.mjs`, `${HOME}/matron/matron.mjs`);
    push(MATRON, join(dir, "ward.config.json"), `${HOME}/matron/ward.config.json`);
    push(MATRON, `${assetsDir}patients.tgz`, `${HOME}/matron/patients.tgz`);
    inside(MATRON, `cd ${HOME}/matron; rm -rf patients; mkdir patients; tar -xzf patients.tgz -C patients; rm patients.tgz`);
    setPolicy(MATRON, "no-internet", NO_INTERNET);
    const node = nodeIn(MATRON);
    // Drills need neither GitHub nor Claude, so they work before the connectors do.
    const drills = { NODE_ENV: "production", HOST: "0.0.0.0", PORT: "8090", CLEAN_CHECKPOINT: cleanCheckpoint };
    register(MATRON, "drills", 8090, drills, [node, `${HOME}/matron/matron.mjs`, "drills"]);
    fly("services", "restart", MATRON, "drills", "-o", org);
    if (!gateways.github || !gateways.claude) {
      console.log("  waiting for the GitHub and Claude connectors");
      return;
    }
    const settings = {
      githubGateway: gateways.github,
      claudeGateway: gateways.claude,
      boardIntake: `http://intake--${RECEPTION}.sprite.internal`,
      cleanCheckpoint,
    };
    push(MATRON, write("settings.json", settings), `${HOME}/matron/settings.json`);
    console.log(inside(MATRON, `${node} ${HOME}/matron/matron.mjs check`));
    if (flags.schedule && fly("automations", "list", "-o", org, MATRON).includes("night-round")) console.log("  the nightly round is already scheduled");
    else if (flags.schedule) {
      const automation = {
        when: { type: "cron", expression: "0 3 * * *", timezone: config.timezone },
        // The platform's own limit is 300 seconds, which would stop a round halfway.
        action: { type: "exec", argv: [node, `${HOME}/matron/matron.mjs`, "round"], after: "sleep_if_woken", timeout: 3600 },
        enabled: true,
      };
      fly("automations", "create", MATRON, "night-round", "-o", org, "--file", write("night-round.json", automation));
      if (!flags.dryRun) console.log(`  a round will run at 03:00, ${config.timezone}`);
    }
  }

  try {
    if (!flags.dryRun && !existsSync(`${assetsDir}matron.mjs`)) throw new Error("Nothing has been built yet. Run npm run build");
    if (flags.receptionOnly) {
      deployReception();
      return;
    }
    createSprites();
    limitConnectors();
    const clean = deployTheatre();
    deployReception();
    deployMatron(clean);
    console.log(flags.dryRun ? "\nThat was a dry run. Nothing was changed." : `\nDone.${settingsHint(gateways)}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
