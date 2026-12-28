import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { newEnough } from "./doctor.ts";
import { parseRepos, wardConfig } from "./init.ts";
import { type Inspection, inspectRepo } from "./inspect.ts";
import { createWard, readWard, saveDeployment } from "./ward-folder.ts";

const scratch = mkdtempSync(join(tmpdir(), "matron-cli-"));
after(() => rmSync(scratch, { recursive: true }));
const folder = () => mkdtempSync(join(scratch, "ward-"));
const matron = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [fileURLToPath(new URL("./main.ts", import.meta.url)), ...args], { encoding: "utf8", env: { ...process.env, ...env } });

const healthy: Inspection = { repo: "ada/engine", refused: null, defaultBranch: "main", ciWorkflow: ".github/workflows/ci.yml", warnings: [] };
const newWard = () => {
  const dir = folder();
  createWard({ dir, config: wardConfig([healthy], "ada", "Europe/London"), deployment: { org: "ada-org", gateways: { github: null, claude: null, visitors: null } } });
  return dir;
};

/** A GitHub that knows one repo, `ada/engine`. */
const github = (paths: Record<string, unknown>) =>
  (async (url: string) => {
    const found = paths[url.replace("https://api.github.com/repos/ada/engine", "").replace(/\?.*/, "")];
    return found === undefined ? new Response("{}", { status: 404 }) : Response.json(found);
  }) as unknown as typeof fetch;
const contents = (value: unknown) => ({ content: Buffer.from(JSON.stringify(value)).toString("base64") });
const FIT = {
  "": { private: false, archived: false, default_branch: "trunk" },
  "/contents/.github/workflows": [{ path: ".github/workflows/release.yml" }, { path: ".github/workflows/test.yaml" }],
  "/contents/package.json": contents({ scripts: { test: "node --test" } }),
  "/contents/package-lock.json": contents({}),
  "/rules/branches/trunk": [{ type: "pull_request", parameters: { required_approving_review_count: 1 } }],
};

describe("admitting a repo", () => {
  test("finds its branch and the workflow that runs the tests", async () => {
    const found = await inspectRepo("ada/engine", undefined, github(FIT));
    assert.equal(found.defaultBranch, "trunk");
    assert.equal(found.ciWorkflow, ".github/workflows/test.yaml");
    assert.equal(found.refused, null);
    assert.equal(found.warnings.length, 1); // Only that there are two workflows.
  });

  test("says when she can watch a repo but not treat it", async () => {
    const vitest = await inspectRepo("ada/engine", undefined, github({ ...FIT, "/contents/package.json": contents({ scripts: { test: "vitest run" } }) }));
    assert.match(vitest.warnings.join(), /score it but not treat it.*node --test/);
  });

  test("says when nothing stops an unreviewed merge", async () => {
    const open = await inspectRepo("ada/engine", undefined, github({ ...FIT, "/rules/branches/trunk": [] }));
    assert.match(open.warnings.join(), /requires an approved pull request/);
  });

  test("refuses a private or missing repo", async () => {
    assert.match((await inspectRepo("ada/engine", undefined, github({}))).refused!, /private/);
    assert.match((await inspectRepo("ada/engine", undefined, github({ "": { private: true } }))).refused!, /private/);
  });

  test("takes names and addresses, and drops repeats", () => {
    assert.deepEqual(parseRepos(["ada/engine https://github.com/ada/loom.git", "Ada/Engine"]), ["Ada/Engine", "ada/loom"]);
    assert.throws(() => parseRepos(["engine"]), /owner\/name/);
  });
});

describe("a ward's folder", () => {
  test("is never overwritten, and keeps its addresses out of Git", () => {
    const dir = newWard();
    assert.equal(readWard(dir).config.patients[0]!.repo, "ada/engine");
    assert.match(readFileSync(join(dir, ".gitignore"), "utf8"), /^deploy\.local\.json$/m);
    assert.throws(() => createWard(readWard(dir)), /already/);
  });

  test("won't save a key as a connector address", () => {
    const dir = newWard();
    for (const key of ["sk-ant-secret", "https://example.com/?key=sk-ant-secret"]) {
      const { status, stdout, stderr } = matron(["connect", "--dir", dir, "--claude", key]);
      assert.equal(status, 1);
      assert.doesNotMatch(stdout + stderr + readFileSync(join(dir, "deploy.local.json"), "utf8"), /secret/);
    }
    const address = "http://sprite.internal/v1/gateway/anthropic/abc";
    assert.equal(matron(["connect", "--dir", dir, "--claude", address]).status, 0);
    assert.equal(readWard(dir).deployment.gateways.claude, address);
  });
});

describe("deploying", () => {
  test("a dry run never calls fly", () => {
    const touched = join(scratch, "touched");
    const fly = join(scratch, "fly");
    writeFileSync(fly, `#!/bin/sh\ntouch "${touched}"\n`);
    chmodSync(fly, 0o755);
    const { status, stdout } = matron(["deploy", "--dry-run", "--public", "--schedule", "--dir", newWard()], { FLY: fly });
    assert.equal(status, 0);
    for (const sprite of ["matron", "theatre-1", "reception"]) assert.match(stdout, new RegExp(`fly sprites create ${sprite} -o ada-org`));
    assert.doesNotMatch(stdout, /^ {2}(created|granted) /m);
    assert.ok(!existsSync(touched));
  });

  test("locks Reception to Cloudflare when the page is there", () => {
    const dir = newWard();
    const dryRun = () => matron(["deploy", "--dry-run", "--dir", dir]).stdout;
    assert.doesNotMatch(dryRun(), /FRONT_DOOR_HASH|VISITOR_ADDRESS_HEADER/);
    saveDeployment(dir, { ...readWard(dir).deployment, front: { url: "https://matron.example.workers.dev", passHash: "a".repeat(64) } });
    assert.match(dryRun(), /FRONT_DOOR_HASH=a{64} --env VISITOR_ADDRESS_HEADER=x-visitor/);
    const only = matron(["deploy", "--dry-run", "--reception", "--public", "--dir", dir]).stdout;
    // The lock is tried before the address opens, and nobody else is touched.
    assert.match(only, /api\/board[\s\S]*--url-auth public/);
    assert.doesNotMatch(only, /-s matron|theatre-1|connections/);
  });

  test("knows which fly is new enough", () => {
    assert.deepEqual(["fly v0.5.42 darwin", "fly v0.6.0", "fly v1.0.0", "fly v0.5.41", "nonsense"].map(newEnough), [true, true, true, false, false]);
  });
});
