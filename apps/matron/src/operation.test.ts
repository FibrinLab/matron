import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import type { TheatreHost } from "@matron/shared";
import { TheatreClient } from "@matron/theatre";
import { openTestWard } from "./local/test-ward.ts";
import { type Referral, closeInterrupted, operate } from "./operation.ts";
import type { Planner } from "./planning.ts";
import type { WardPatient } from "./ward.ts";

const ROUND = "2026-12-29";
let t: Awaited<ReturnType<typeof openTestWard>>;
let tinsel: WardPatient, pudding: WardPatient, sprout: WardPatient;

beforeEach(async () => {
  t = await openTestWard();
  [tinsel, pudding, sprout] = t.patients as [WardPatient, WardPatient, WardPatient];
  t.ward.memory.openRound(ROUND, t.ward.now());
});
afterEach(() => t.close());

async function refer(patient: WardPatient): Promise<Referral> {
  const commit = await t.ward.github.headCommit(patient.repo, "main");
  return { commit, source: await t.ward.github.readSource(patient.repo, commit) };
}
const operateOn = async (patient: WardPatient, round = ROUND) => operate(t.ward, patient, round, await refer(patient));
const issues = (patient: WardPatient) => t.fake.state[patient.repo]!.issues;
const pulls = (patient: WardPatient) => t.fake.state[patient.repo]!.pulls;

/** Theatre's host, with some of its behaviour changed. */
const rig = (change: Partial<TheatreHost>) => {
  const { host } = t;
  const rigged: TheatreHost = {
    name: host.name,
    url: () => host.url(),
    checkpoint: (name) => host.checkpoint(name),
    restore: (name) => host.restore(name),
    ...change,
  };
  t.ward.theatre = new TheatreClient(rigged, 20);
};

describe("RECOVERED", () => {
  test("opens a pull request holding only the intended change", async () => {
    const admission = await operateOn(pudding);
    assert.equal(admission.outcome, "RECOVERED");
    const [pull, ...others] = pulls(pudding);
    assert.equal(others.length, 0);
    assert.equal(pull!.head, `matron/${admission.signature}-1`);
    assert.equal(admission.link, `https://github.test/${pudding.repo}/pull/${pull!.number}`);
    assert.match(pull!.body, /4 of 5 passing[\s\S]*5 of 5 passing/);

    const { source } = await refer(pudding);
    for (const { path, content } of source) {
      const expected = path === "src/vat.ts" ? content.replace("Math.floor", "Math.round") : content;
      assert.equal(t.fake.read(pudding.repo, pull!.head, path), expected);
      assert.equal(t.fake.read(pudding.repo, "main", path), content);
    }
    assert.equal(issues(pudding).length, 0);
  });

  test("a second operation finds the open pull request and doesn't open another", async () => {
    const first = await operateOn(pudding);
    t.ward.memory.openRound("next", t.ward.now());
    const second = await operateOn(pudding, "next");
    assert.deepEqual([second.outcome, second.link], ["REFERRED", first.link]);
    assert.equal(pulls(pudding).length, 1);
    assert.equal(issues(pudding).length, 0);
  });

  test("text from Claude can't notify anyone", async () => {
    t.ward.planner = {
      plan: async () => ({
        decision: "treat", tokens: 1, diagnosis: "ask @someone", newFiles: [], prTitle: "Hi @team\nfoo", prSummary: "cc @everyone",
        edits: [{ path: "src/vat.ts", find: "Math.floor", replace: "Math.round" }],
      }),
    };
    await operateOn(pudding);
    const { title, body } = pulls(pudding)[0]!;
    assert.doesNotMatch(title + body, /@\w/);
    assert.doesNotMatch(title, /\n/);
  });
});

describe("REVERSED", () => {
  test("harm is noticed, undone, proved four ways and bleeped", async () => {
    const admission = await operateOn(sprout);
    assert.equal(admission.outcome, "REVERSED");
    const { oldProcessId, newProcessId, ...checks } = admission.evidence!;
    assert.deepEqual(checks, { restarted: true, markerGone: true, sourceMatches: true, testsMatch: true });
    assert.notEqual(oldProcessId, newProcessId);

    const [first, second] = t.ward.memory.treatments(admission.id);
    assert.equal(first!.verdict, "worse");
    assert.deepEqual(first!.broken, ["test/shopping.test.ts > shopping > never promises sprouts we don't have"]);
    assert.equal(second!.verdict, null);

    assert.equal(pulls(sprout).length, 0);
    assert.equal(issues(sprout).length, 1);
    assert.match(issues(sprout)[0]!.body, /Math\.ceil/);
    assert.match(issues(sprout)[0]!.body, /Contamination marker gone \| Yes/);
  });

  test("Claude sees the broken test only on the second attempt", async () => {
    await operateOn(sprout);
    const [first, second] = t.planner.requests;
    assert.doesNotMatch(first!.prompt, /never promises/);
    assert.match(second!.prompt, /never promises/);
  });

  test("results are saved before every restore", async () => {
    const saved: number[] = [];
    rig({
      restore: (name) => {
        if (name === "baseline") saved.push(t.ward.memory.treatments(t.ward.memory.unfinishedAdmissions()[0]!.id).length);
        return t.host.restore(name);
      },
    });
    await operateOn(sprout);
    assert.deepEqual(saved, [1]);
  });

  test("a treatment that failed is remembered, and refused next time", async () => {
    await operateOn(sprout);
    t.ward.memory.openRound("next", t.ward.now());
    const again = await operateOn(sprout, "next");
    assert.match(t.ward.memory.treatments(again.id)[0]!.note!, /already failed/);
    assert.match(t.planner.requests[2]!.prompt, /result="failed"/);
  });
});

describe("REFERRED", () => {
  const always = (plan: Awaited<ReturnType<Planner["plan"]>>): Planner => ({ plan: async () => plan });

  test("when Claude declines straight away", async () => {
    t.ward.planner = always({ decision: "refer", diagnosis: "These contradict.", tokens: 10 });
    const admission = await operateOn(sprout);
    assert.equal(admission.outcome, "REFERRED");
    assert.match(issues(sprout)[0]!.body, /These contradict/);
  });

  test("when every patch fails the safety checks, and Claude is told why", async () => {
    const prompts: string[] = [];
    t.ward.planner = {
      plan: async ({ prompt }) => {
        prompts.push(prompt);
        return {
          decision: "treat", tokens: 10, diagnosis: "", newFiles: [], prTitle: "", prSummary: "",
          edits: [{ path: "test/kitchen.test.ts", find: "4);\n  });\n});", replace: "3);\n  });\n});" }],
        };
      },
    };
    const admission = await operateOn(sprout);
    assert.equal(admission.outcome, "REFERRED");
    assert.equal(admission.evidence, null);
    assert.match(prompts[1]!, /is a test file/);
  });

  test("when Claude's allowance is spent", async () => {
    t.ward.memory.addTokens(ROUND, 200_000);
    const admission = await operateOn(pudding);
    assert.equal(admission.outcome, "REFERRED");
    assert.equal(t.planner.requests.length, 0);
  });
});

test("NOT_REPRODUCED when the tests pass in theatre", async () => {
  const admission = await operateOn(tinsel);
  assert.equal(admission.outcome, "NOT_REPRODUCED");
  assert.equal(issues(tinsel).length, 1);
});

describe("ABANDONED", () => {
  test("when theatre dies in the middle, and theatre is clean afterwards", async () => {
    const { planner } = t;
    t.ward.planner = {
      plan: (request) => {
        setTimeout(() => void t.host.kill(), 50);
        return planner.plan(request);
      },
    };
    const admission = await operateOn(pudding);
    assert.equal(admission.outcome, "ABANDONED");
    assert.equal(issues(pudding).length, 1);
    assert.equal(t.ward.memory.theatreFault("theatre-1"), null);
    assert.equal((await t.ward.theatre.health()).admission, null);
  });

  test("when Claude can't be reached", async () => {
    t.ward.planner = { plan: () => Promise.reject(new Error("503")) };
    assert.equal((await operateOn(pudding)).outcome, "ABANDONED");
  });

  test("when a restore quietly does nothing, theatre is closed", async () => {
    rig({ restore: async (name) => (name === "clean" ? t.host.restore(name) : undefined) });
    t.ward.limits.restoreMs = 300;
    const admission = await operateOn(sprout);
    assert.equal(admission.outcome, "ABANDONED");
    assert.equal(admission.evidence!.restarted, false);
    assert.match(t.ward.memory.theatreFault("theatre-1")!, /couldn't be proved/);
  });

  test("when a restore restarts theatre but leaves the disk as it was, the marker gives it away", async () => {
    rig({
      restore: async (name) => {
        if (name === "baseline") await t.host.checkpoint("baseline");
        await t.host.restore(name);
      },
    });
    const admission = await operateOn(sprout);
    const { restarted, markerGone, sourceMatches } = admission.evidence!;
    assert.deepEqual({ restarted, markerGone, sourceMatches }, { restarted: true, markerGone: false, sourceMatches: false });
    assert.ok(t.ward.memory.theatreFault("theatre-1"));
  });

  test("an operation cut short by a crash is closed off, not resumed", async () => {
    const { commit } = await refer(pudding);
    t.ward.memory.admit({ id: "crashed", roundId: ROUND, patientId: pudding.id, commit: commit.sha, admittedAt: t.ward.now() });
    t.ward.memory.setState("crashed", "TREATED");
    await closeInterrupted(t.ward, t.patients);
    const admission = t.ward.memory.admission(ROUND, pudding.id)!;
    assert.equal(admission.outcome, "ABANDONED");
    assert.ok(admission.link);
    assert.deepEqual(t.ward.memory.unfinishedAdmissions(), []);
  });
});

test("GitHub failing on the bleep doesn't lose the outcome", async () => {
  t.fake.fault = (method, path) => (method === "POST" && path.endsWith("/issues") ? 500 : null);
  const admission = await operateOn(sprout);
  assert.deepEqual([admission.outcome, admission.link], ["REVERSED", null]);
});
