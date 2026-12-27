import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { type RepoFile, isAllowedPath, scoreRews } from "@matron/shared";
import { GitHub, GitHubError, UnsuitableSource } from "./github.ts";
import { FakeGitHub, behindGateway } from "./local/fake-github.ts";
import { takeObservations } from "./observations.ts";
import { gatewayRefusesMerge } from "./safety-check.ts";

const now = Date.parse("2026-12-29T03:00:00Z");
const DAY = 86_400_000;
const repo = "ward/pudding";
const patient = { repo, defaultBranch: "main", ciWorkflow: ".github/workflows/ci.yml" };
const baseUrl = "https://gateway.test";
const files: RepoFile[] = [
  { path: "src/vat.ts", mode: "100644", encoding: "utf-8", content: "floor £\n" },
  { path: "logo.png", mode: "100644", encoding: "base64", content: Buffer.from([137, 80, 0, 255]).toString("base64") },
];

let fake: FakeGitHub;
let github: GitHub;
beforeEach(() => {
  fake = new FakeGitHub(() => now);
  fake.addRepo(repo, files, [{ conclusion: "success", daysAgo: 1 }]);
  github = new GitHub({ baseUrl, fetch: behindGateway([repo], fake.fetch), retryMs: 1 });
});
const run = (conclusion: string, daysAgo: number, event = "push", path = patient.ciWorkflow) => ({ conclusion, event, path, at: now - daysAgo * DAY });

describe("reading and writing", () => {
  test("source comes back byte for byte", async () => {
    assert.deepEqual(await github.readSource(repo, await github.headCommit(repo, "main")), files);
  });

  test("a branch and pull request hold only the change, and main doesn't move", async () => {
    const base = await github.headCommit(repo, "main");
    const patched = [{ path: "src/vat.ts", content: "round £\n", mode: "100644" as const }];
    assert.equal(await github.createBranch(repo, "matron/abc-1", base, patched, "fix"), true);
    assert.equal(await github.createBranch(repo, "matron/abc-1", base, patched, "fix"), false);
    const url = await github.openPull(repo, { title: "t", body: "b", head: "matron/abc-1", base: "main" });
    assert.equal(url, "https://github.test/ward/pudding/pull/1");
    assert.equal(fake.read(repo, "matron/abc-1", "src/vat.ts"), "round £\n");
    assert.equal(fake.read(repo, "main", "src/vat.ts"), "floor £\n");
    assert.equal((await github.pulls(repo, "open"))[0]!.branch, "matron/abc-1");
  });

  test("a repo with too many files is unsuitable", async () => {
    fake.addRepo(repo, Array.from({ length: 501 }, (_, i) => ({ ...files[0]!, path: `f${i}` })), []);
    await assert.rejects(github.readSource(repo, await github.headCommit(repo, "main")), UnsuitableSource);
  });

  test("lists longer than a page are read to the end", async () => {
    for (let i = 0; i < 101; i++) await github.openIssue(repo, { title: `${i}`, body: "" });
    assert.equal((await github.openIssues(repo)).length, 101);
  });
});

describe("failures", () => {
  test("a read is tried three times", async () => {
    let calls = 0;
    fake.fault = () => (++calls < 3 ? 502 : null);
    await github.headCommit(repo, "main");
    assert.equal(calls, 3);
  });

  test("a write is never repeated", async () => {
    fake.fault = () => 502;
    await assert.rejects(github.openIssue(repo, { title: "", body: "" }), GitHubError);
    assert.equal(fake.log.length, 1);
  });

  test("a missing repo isn't retried", async () => {
    fake.fault = () => 404;
    await assert.rejects(github.headCommit(repo, "main"), GitHubError);
    assert.equal(fake.log.length, 1);
  });
});

describe("what Matron can't do", () => {
  test("the client has only these functions, and none can merge, delete or change settings", () => {
    assert.deepEqual(Object.getOwnPropertyNames(GitHub.prototype).sort(), [
      "completedRuns", "constructor", "createBranch", "headCommit", "openIssue", "openIssues", "openPull", "pulls", "readSource",
    ]);
  });

  test("the gateway's list leaves out everything dangerous", () => {
    const refused = ["", "/pulls/14/merge", "/merges", "/git/refs/heads/main", "/contents/src/vat.ts", "/rulesets", "/branches/main/protection", "/commits/"];
    for (const path of refused) assert.ok(!isAllowedPath([repo], `/repos/${repo}${path}`), path);
    assert.ok(!isAllowedPath([repo], "/graphql"));
    assert.ok(!isAllowedPath([repo], "/repos/ward/other/pulls"));
    assert.ok(isAllowedPath([repo], `/repos/${repo}/pulls`));
  });

  test("the safety check passes only on the gateway's own refusal", async () => {
    assert.deepEqual(await gatewayRefusesMerge(repo, { baseUrl, fetch: behindGateway([repo], fake.fetch) }), { refused: true });
    // Straight to GitHub, which answers 404, or 403 in its own name.
    assert.equal((await gatewayRefusesMerge(repo, { baseUrl, fetch: fake.fetch })).refused, false);
    fake.fault = () => 403;
    assert.equal((await gatewayRefusesMerge(repo, { baseUrl, fetch: fake.fetch })).refused, false);
    const broken = async () => { throw new Error("no network"); };
    assert.equal((await gatewayRefusesMerge(repo, { baseUrl, fetch: broken })).refused, false);
  });
});

describe("observations", () => {
  const take = () => takeObservations(github, patient, now);

  test("a healthy repo", async () => {
    assert.deepEqual(await take(), {
      ci: { latest: "passed", failedRuns7d: 0, history: ["passed"] },
      oldestCriticalIssueHours: null,
      oldestDependencyPrDays: null,
      stalestPrDays: null,
      daysSinceCommit: 0,
    });
  });

  test("a failed GitHub call gives obs overdue, not a zero", async () => {
    fake.fault = (_, path) => (path.endsWith("/actions/runs") ? 500 : null);
    assert.deepEqual(scoreRews(await take()), { complete: false, missing: ["ci"] });
  });

  test("counts the right runs", async () => {
    fake.state[repo]!.runs = [
      run("cancelled", 0.1),
      run("success", 0.2, "pull_request"),
      run("success", 0.3, "push", ".github/workflows/other.yml"),
      run("timed_out", 1),
      run("startup_failure", 2, "schedule"),
      run("failure", 6.9),
      run("failure", 7.1),
    ];
    assert.deepEqual((await take()).ci, {
      latest: "failed",
      failedRuns7d: 3,
      history: ["failed", "failed", "failed", "failed"],
    });
  });

  test("no runs of the workflow means not monitored", async () => {
    fake.state[repo]!.runs = [run("success", 1, "push", "other.yml")];
    assert.equal((await take()).ci, "not-monitored");
  });

  test("ages of issues and pull requests", async () => {
    const issue = { title: "", body: "", state: "open" as const };
    fake.state[repo]!.issues = [
      { ...issue, number: 1, labels: ["Critical"], createdAt: now - 2 * DAY },
      { ...issue, number: 2, labels: ["bug"], createdAt: now - 90 * DAY },
    ];
    const pull = { title: "", body: "", head: "x", base: "main", state: "open" as const, mergedAt: null };
    fake.state[repo]!.pulls = [
      { ...pull, number: 3, author: "dependabot[bot]", createdAt: now - 20 * DAY, updatedAt: now },
      { ...pull, number: 4, author: "matron-bot", createdAt: now - 50 * DAY, updatedAt: now - 15 * DAY },
    ];
    const obs = await take();
    assert.deepEqual([obs.oldestCriticalIssueHours, obs.oldestDependencyPrDays, obs.stalestPrDays], [48, 20, 15]);
  });
});
