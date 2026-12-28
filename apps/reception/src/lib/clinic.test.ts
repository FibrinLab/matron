import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type Seen, clerk, shareText } from "./clerking.ts";
import { examine, mainWorkflow, readRepoName } from "./clinic.ts";

const now = Date.parse("2026-12-29T12:00:00Z");
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();

/** GitHub, as a list of answers by the start of the path. Anything else is a 404. */
function github(answers: Record<string, unknown>) {
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    const path = url.replace("https://api.github.com/repos/", "");
    asked.push(path);
    const key = Object.keys(answers).sort((a, b) => b.length - a.length).find((start) => path.startsWith(start));
    const answer = key === undefined ? 404 : answers[key];
    return typeof answer === "number" ? new Response("{}", { status: answer }) : Response.json(answer);
  }) as unknown as typeof fetch;
  return { fetcher, asked };
}
const run = (conclusion: string, days: number, path = ".github/workflows/ci.yml", event = "push") => ({ path, event, conclusion, created_at: ago(days) });
const well = {
  "a/b": { full_name: "a/b", default_branch: "trunk", archived: false, language: "TypeScript", stargazers_count: 1, open_issues_count: 3, created_at: ago(800) },
  "a/b/actions/runs": { workflow_runs: [run("success", 1), run("success", 2)] },
  "a/b/issues": [],
  "a/b/pulls": [],
  "a/b/commits": [{ commit: { committer: { date: ago(1) } } }],
};

describe("the name of a repo", () => {
  test("a name or any link to it will do", () => {
    for (const typed of ["a/b.js", " https://github.com/a/b.js ", "github.com/a/b.js/pulls?q=1", "http://www.github.com/a/b.js#readme", "https://github.com/a/b.js.git"]) {
      assert.equal(readRepoName(typed), "a/b.js", typed);
    }
  });
  test("anything else is turned away, and never reaches a web address", () => {
    for (const typed of ["", "a", "a/", "/b", "a/..", "a/.", "-a/b", "a b/c", "https://gitlab.com/a/b", "a/b c", "a/%2e%2e", "../../user", "a/<b>"]) {
      assert.equal(readRepoName(typed), null, typed);
    }
  });
});

describe("a check-up", () => {
  test("a healthy repo is stable, in seven reads", async () => {
    const { fetcher, asked } = github(well);
    const seen = await examine("a/b", now, fetcher);
    assert.ok(seen.kind === "seen" && seen.rews.complete);
    assert.deepEqual([seen.rews.total, seen.rews.status, seen.workflow], [0, "stable", ".github/workflows/ci.yml"]);
    assert.ok(asked.length <= 7, `${asked.length} reads`);
    assert.ok(asked.some((path) => path.includes("branch=trunk")));
  });

  test("a sick one gets every point it has earned", async () => {
    const { fetcher } = github({
      ...well,
      "a/b/actions/runs": { workflow_runs: [run("failure", 1), run("failure", 2), run("failure", 3)] },
      "a/b/issues": [{ labels: [{ name: "Critical" }], created_at: ago(3) }, { labels: [{ name: "critical" }], created_at: ago(99), pull_request: {} }],
      "a/b/pulls": [
        { number: 1, user: { login: "dependabot[bot]" }, created_at: ago(20), updated_at: ago(1) },
        { number: 2, user: { login: "someone" }, created_at: ago(40), updated_at: ago(15) },
      ],
      "a/b/commits": [{ commit: { committer: { date: ago(31) } } }],
    });
    const seen = await examine("a/b", now, fetcher);
    assert.ok(seen.kind === "seen" && seen.rews.complete);
    assert.deepEqual([seen.rews.total, seen.rews.status], [11, "critical"]);
    const { diagnosis, treatment, examination, tellingOff } = clerk(seen, now);
    assert.equal(diagnosis, "Acute build failure, untreated critical issue, recurrent build failure, chronic dependency neglect, pull request pressure sores, with prolonged unconsciousness");
    assert.equal(treatment.length, 6);
    assert.match(examination.join(" "), /build failed\. 3 failed builds.*open for 3 days.*waited 20 days.*for 15 days.*31 days ago/);
    assert.match(tellingOff, /main|Main/);
  });

  test("a missing answer gives no score, and not a zero", async () => {
    const { fetcher } = github({ ...well, "a/b/pulls": 500 });
    const seen = await examine("a/b", now, fetcher);
    assert.ok(seen.kind === "seen" && !seen.rews.complete);
    assert.match(clerk(seen, now).tellingOff, /won't make a number up/);
    assert.match(clerk(seen, now).diagnosis, /don't guess/);
    assert.match(shareText(seen, clerk(seen, now), "https://x.test"), /obs overdue/);
  });

  test("no builds is never called a passing build", async () => {
    const { fetcher } = github({ ...well, "a/b/actions/runs": { workflow_runs: [] } });
    const seen = await examine("a/b", now, fetcher);
    assert.ok(seen.kind === "seen" && seen.rews.complete && !seen.rews.monitored);
    assert.match(clerk(seen, now).diagnosis, /no monitor/);
    assert.match(clerk(seen, now).treatment.join(), /Add a build/);
  });

  test("GitHub's limit, a missing repo, an archived one and a dead line are told apart", async () => {
    const kind = async (answers: Record<string, unknown>) => (await examine("a/b", now, github(answers).fetcher)).kind;
    assert.equal(await kind({}), "not-found");
    assert.equal(await kind({ "a/b": 403 }), "busy");
    assert.equal(await kind({ ...well, "a/b/issues": 429 }), "busy");
    assert.equal(await kind({ ...well, "a/b/actions/runs": 403 }), "busy");
    assert.equal(await kind({ "a/b": 502 }), "unreachable");
    assert.equal(await kind({ "a/b": { ...well["a/b"], archived: true } }), "archived");
    assert.equal((await examine("a/b", now, (() => Promise.reject(new Error("offline"))) as typeof fetch)).kind, "unreachable");
  });
});

test("the workflow she reads is the busiest that sounds like a test, and never a schedule or a page deploy", () => {
  const runs = (list: [string, string][]) => list.map(([path, event]) => ({ path, event, conclusion: "success", createdAt: now }));
  const flow = (name: string) => `.github/workflows/${name}.yml`;
  assert.equal(mainWorkflow(runs([[flow("release"), "push"], [flow("release"), "push"], [flow("node-tests"), "push"]])), flow("node-tests"));
  assert.equal(mainWorkflow(runs([[flow("specialcircle"), "push"], [flow("deploy"), "push"], [flow("deploy"), "push"]])), flow("deploy"));
  assert.equal(mainWorkflow(runs([[flow("ci"), "schedule"], ["dynamic/pages/pages-build-deployment", "push"]])), null);
});

test("a healthy patient is sent home, with a link that brings it back", async () => {
  const seen = (await examine("a/b", now, github(well).fetcher)) as Seen;
  const clerking = clerk(seen, now);
  assert.equal(clerking.history, "TypeScript, 2 years old. 1 star. Open issues and pull requests: 3.");
  assert.deepEqual([clerking.diagnosis, clerking.treatment.length], ["Nothing abnormal detected", 1]);
  const text = shareText(seen, clerking, "https://ward.test");
  assert.ok(text.endsWith("https://ward.test/?repo=a/b#clinic"));
  assert.match(text, /stable, with an early warning score of 0/);
  assert.equal(readRepoName(new URL(text.split("\n").at(-1)!).searchParams.get("repo")!), "a/b");
});
