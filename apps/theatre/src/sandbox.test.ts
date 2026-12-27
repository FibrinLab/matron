// Needs bubblewrap, and a user called `patient` that sudo can switch to. Skipped where those are missing.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { RepoFile } from "@matron/shared";
import { TheatreClient } from "./client.ts";
import { LocalTheatreHost } from "./local-host.ts";
import { Sandbox } from "./sandbox.ts";

const works = (() => {
  try {
    new Sandbox("patient").check();
    return true;
  } catch {
    return false;
  }
})();

const file = (path: string, content: string): RepoFile => ({ path, mode: "100644", encoding: "utf-8", content });
const files = (body: string) => [
  file("package.json", JSON.stringify({ type: "module", scripts: { test: 'node --test "test/**/*.test.ts"' } })),
  file("package-lock.json", JSON.stringify({ lockfileVersion: 3, packages: { "": {} } })),
  file("test/a.test.ts", `import { test } from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import net from "node:net"; import { spawn } from "node:child_process";\n${body}`),
];

describe("the sandbox", { skip: works ? false : "bubblewrap isn't set up here" }, () => {
  let dir: string;
  let host: LocalTheatreHost;
  let theatre: TheatreClient;
  const runOnce = async (body: string, testTimeoutMs = 30_000) => {
    await theatre.admit({ id: "1", repo: "demo/patient", commit: "a".repeat(40), files: files(body) });
    const [run] = await theatre.run({ kind: "baseline", testTimeoutMs }, 60_000);
    await host.restore("clean");
    return run!;
  };

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "matron-sandbox-"));
    chmodSync(dir, 0o755);
    host = new LocalTheatreHost("theatre-test", dir, { THEATRE_SANDBOX_USER: "patient", SECRET: "a made-up secret" });
    theatre = new TheatreClient(host, 50);
    await host.open();
  });
  after(async () => {
    await host.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  test("tests run and report as usual, and can use a scratch folder", async () => {
    const run = await runOnce(`
      test("passes", () => { fs.mkdirSync(process.env.TMPDIR + "/own/folder", { recursive: true }); fs.writeFileSync(process.env.TMPDIR + "/own/folder/note", "hello"); fs.chmodSync(process.env.TMPDIR + "/own", 0); });
      test("fails", () => assert.equal(1, 2));`);
    assert.equal(run.ran, true, run.logTail);
    assert.deepEqual(run.tests.map(({ id, status }) => [id, status]), [
      ["test/a.test.ts > passes", "passed"],
      ["test/a.test.ts > fails", "failed"],
      ["test/a.test.ts", "passed"],
    ]);
  });

  test("tests can't see theatre, its settings, the control socket or the network, or change the source", async () => {
    const port = new URL(host.url()).port;
    const run = await runOnce(`
      const refused = (host, port) => new Promise((yes, no) => net.connect(port, host).on("error", yes).on("connect", () => no(new Error("connected to " + host))));
      test("theatre's folder", () => assert.equal(fs.existsSync(${JSON.stringify(dir)}), false));
      test("control socket", () => { for (const p of ["/.sprite", "/home", "/root", "/etc/passwd"]) assert.equal(fs.existsSync(p), false, p); });
      test("settings", () => assert.equal(JSON.stringify(process.env).includes("made-up secret"), false));
      test("theatre's port", () => refused("127.0.0.1", ${port}));
      test("internet", () => refused("1.1.1.1", 443));
      test("source", () => assert.throws(() => fs.writeFileSync("package.json", "{}"), /EROFS|read-only/i));`);
    assert.equal(run.ran, true, run.logTail);
    assert.deepEqual(run.tests.filter(({ status }) => status !== "passed"), []);
    assert.equal(run.tests.length, 7);
  });

  test("a run that never ends is stopped, and so is anything it started", async () => {
    const started = Date.now();
    const run = await runOnce(`
      test("hangs", async () => { spawn("sleep", ["300"], { detached: true, stdio: "ignore" }).unref(); await new Promise((r) => setTimeout(r, 300_000)); });`, 2000);
    assert.equal(run.ran, false);
    assert.ok(Date.now() - started < 20_000);
    // Dead processes that nothing has collected yet don't count.
    const left = spawnSync("ps", ["-o", "stat=,cmd=", "-u", "patient"], { encoding: "utf8" }).stdout.split("\n");
    assert.deepEqual(left.filter((line) => line && !line.startsWith("Z")), []);
  });
});
