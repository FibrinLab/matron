import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { RepoFile } from "@matron/shared";
import { countTests, matchesBaseline, readBaseline } from "@matron/shared";
import { TheatreClient, TheatreError } from "./client.ts";
import { LocalTheatreHost } from "./local-host.ts";
import { install, runTests } from "./test-runner.ts";

const patients = fileURLToPath(new URL("../../../patients", import.meta.url));

function sourceOf(patient: string): RepoFile[] {
  const root = join(patients, patient);
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => !path.includes("node_modules") && statSync(join(root, path)).isFile())
    .map((path) => ({
      path: relative(root, join(root, path)),
      mode: "100644",
      encoding: "utf-8",
      content: readFileSync(join(root, path), "utf8"),
    }));
}

const file = (path: string, content: string): RepoFile => ({ path, mode: "100644", encoding: "utf-8", content });
const commit = "a".repeat(40);
const admission = (files: RepoFile[]) => ({ id: "1", repo: "demo/patient", commit, files });
const jobMs = 60_000;
const testTimeoutMs = 30_000;

let dir: string;
let host: LocalTheatreHost;
let theatre: TheatreClient;

before(() => {
  dir = mkdtempSync(join(tmpdir(), "matron-theatre-"));
  host = new LocalTheatreHost("theatre-test", dir);
  theatre = new TheatreClient(host, 50);
});
beforeEach(() => host.open());
after(async () => {
  await host.kill();
  rmSync(dir, { recursive: true, force: true });
});

test("admit, baseline, damage, restore and verify", async () => {
  const sourceHash = await theatre.admit(admission(sourceOf("patient-sprout")));
  const [first, second] = await theatre.run({ kind: "baseline", testTimeoutMs }, jobMs);
  const baseline = readBaseline(first!, second!);
  assert.deepEqual(baseline.targets, ["test/kitchen.test.ts > kitchen > makes sure nobody goes short"]);
  assert.deepEqual(baseline.flaky, []);
  assert.deepEqual(countTests(first!), { passed: 3, total: 4 });
  await host.checkpoint("baseline");
  const before = await theatre.health();
  assert.equal(before.sourceHash, sourceHash);
  assert.equal(before.contaminated, false);

  const source = sourceOf("patient-sprout").find(({ path }) => path === "src/sprouts.ts")!.content;
  const files = [{ path: "src/sprouts.ts", content: source.replace("Math.floor", "Math.ceil"), mode: "100644" as const }];
  const [damaged] = await theatre.run({ kind: "treat", files, testTimeoutMs }, jobMs);
  assert.ok(!matchesBaseline(baseline, damaged!));
  const during = await theatre.health();
  assert.equal(during.contaminated, true);
  assert.notEqual(during.sourceHash, sourceHash);
  await assert.rejects(theatre.run({ kind: "verify", testTimeoutMs }, jobMs), /contaminated/);

  await host.restore("baseline");
  const restored = await theatre.waitForRestart(before.processId, 10_000);
  assert.notEqual(restored.processId, before.processId);
  assert.equal(restored.contaminated, false);
  assert.equal(restored.sourceHash, sourceHash);
  const [verified] = await theatre.run({ kind: "verify", testTimeoutMs }, jobMs);
  assert.ok(matchesBaseline(baseline, verified!));
});

describe("test results", () => {
  const pkg = file("package.json", JSON.stringify({ type: "module", scripts: { test: 'node --test "test/**/*.test.ts"' } }));
  const lock = file("package-lock.json", JSON.stringify({ lockfileVersion: 3, packages: { "": {} } }));
  const runOnce = async (files: RepoFile[], timeout = testTimeoutMs) => {
    await theatre.admit(admission([pkg, lock, ...files]));
    return (await theatre.run({ kind: "verify", testTimeoutMs: timeout }, jobMs))[0]!;
  };

  test("cover nesting, skips, to-dos, repeated names and files that can't load", async () => {
    const run = await runOnce([
      file(
        "test/a.test.ts",
        `import { describe, test } from "node:test";
        describe("outer", () => {
          describe("inner", () => test("deep", () => {}));
          test("skipped", { skip: true }, () => {});
          test("later", { todo: true }, () => { throw new Error("not yet"); });
          test("twice", () => {});
          test("twice", () => { throw new Error("boom"); });
        });`,
      ),
      file("test/b.test.ts", `import "./missing.ts";`),
    ]);
    assert.equal(run.ran, true);
    assert.equal(run.exitCode, 1);
    assert.deepEqual(run.tests.map(({ id, status }) => `${status} ${id}`).sort(), [
      "failed test/a.test.ts > outer > twice #2",
      "failed test/b.test.ts",
      "passed test/a.test.ts",
      "passed test/a.test.ts > outer > inner > deep",
      "passed test/a.test.ts > outer > twice",
      "skipped test/a.test.ts > outer > skipped",
      "todo test/a.test.ts > outer > later",
    ]);
    assert.equal(run.tests.find(({ id }) => id.endsWith("#2"))!.message, "boom");
  });

  test("a suite with no tests didn't run", async () => {
    assert.equal((await runOnce([file("src/x.ts", "")])).ran, false);
  });

  test("a hanging suite is stopped, and didn't run", async () => {
    const hang = `import { test } from "node:test"; test("for ever", () => new Promise(() => setInterval(() => {}, 1000)));`;
    const run = await runOnce([file("test/a.test.ts", hang)], 1500);
    assert.equal(run.ran, false);
    assert.ok(run.durationMs < 10_000);
  });

  test("the patient can't see theatre's environment", async () => {
    const run = await runOnce([
      file("test/a.test.ts", `import { test } from "node:test"; test("env " + ("THEATRE_ROOT" in process.env), () => {});`),
    ]);
    assert.ok(run.tests.some(({ id }) => id.endsWith("env false")));
  });
});

test("npm is told which certificate to trust, and the patient's own tests aren't", async () => {
  const work = mkdtempSync(join(tmpdir(), "matron-install-"));
  const { PATH, NODE_EXTRA_CA_CERTS } = process.env;
  try {
    mkdirSync(join(work, "bin"));
    writeFileSync(join(work, "bin/npm"), '#!/bin/sh\necho "$1 [$NODE_EXTRA_CA_CERTS]" >> seen.txt\n');
    chmodSync(join(work, "bin/npm"), 0o755);
    writeFileSync(join(work, "package-lock.json"), "{}");
    process.env.PATH = `${join(work, "bin")}:${PATH}`;
    process.env.NODE_EXTRA_CA_CERTS = "/some/bundle.pem";
    await install(work);
    await runTests(work, testTimeoutMs);
    assert.equal(readFileSync(join(work, "seen.txt"), "utf8"), "ci [/some/bundle.pem]\ntest []\n");
  } finally {
    process.env.PATH = PATH;
    if (NODE_EXTRA_CA_CERTS === undefined) delete process.env.NODE_EXTRA_CA_CERTS;
    else process.env.NODE_EXTRA_CA_CERTS = NODE_EXTRA_CA_CERTS;
    rmSync(work, { recursive: true, force: true });
  }
});

describe("refusals", () => {
  const minimal = [file("package.json", "{}")];

  test("a second patient, until theatre is clean again", async () => {
    await theatre.admit(admission(minimal));
    await assert.rejects(theatre.admit(admission(minimal)), /409/);
    await host.restore("clean");
    await theatre.admit(admission(minimal));
  });

  test("two jobs at once", async () => {
    await theatre.admit(admission(sourceOf("patient-tinsel")));
    const job = theatre.run({ kind: "baseline", testTimeoutMs }, jobMs);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await assert.rejects(theatre.run({ kind: "verify", testTimeoutMs }, jobMs), /in use/);
    await job;
  });

  test("a job with nobody admitted", () => assert.rejects(theatre.run({ kind: "verify", testTimeoutMs }, jobMs), /Nobody/));

  test("paths and links that leave the repo", async () => {
    await assert.rejects(theatre.admit(admission([file("../escape.ts", "x")])), /leaves the repo/);
    await assert.rejects(theatre.admit(admission([{ ...file("link", "../../etc"), mode: "120000" }])), /links outside/);
  });

  test("a patch that writes through a symlink", async () => {
    await theatre.admit(admission([file("src/a.ts", "x"), { ...file("link", "src"), mode: "120000" }]));
    const files = [{ path: "link/a.ts", content: "y", mode: "100644" as const }];
    await assert.rejects(theatre.run({ kind: "treat", files, testTimeoutMs }, jobMs), /symlink/);
  });

  test("a missing lockfile", async () => {
    await theatre.admit(admission(minimal));
    await assert.rejects(theatre.run({ kind: "baseline", testTimeoutMs }, jobMs), /package-lock/);
  });
});

test("a theatre that dies is an error, not a hang", async () => {
  await theatre.admit(admission(sourceOf("patient-tinsel")));
  const job = theatre.run({ kind: "baseline", testTimeoutMs }, jobMs);
  setTimeout(() => void host.kill(), 100);
  await assert.rejects(job, TheatreError);
});
