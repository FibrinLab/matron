import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type Observations, scoreRews, statusFor, trend } from "./rews.ts";

const well: Observations = {
  ci: { latest: "passed", failedRuns7d: 0, history: [] },
  oldestCriticalIssueHours: null,
  oldestDependencyPrDays: null,
  stalestPrDays: null,
  daysSinceCommit: 0,
};

function total(change: Partial<Observations>, dormant = false): number {
  const rews = scoreRews({ ...well, ...change }, { dormant });
  assert.ok(rews.complete);
  return rews.total;
}

describe("REWS scoring", () => {
  test("a healthy repo scores 0", () => assert.equal(total({}), 0));

  const rows: [string, Partial<Observations>, number][] = [
    ["main build failing", { ci: { latest: "failed", failedRuns7d: 1, history: [] } }, 3],
    ["2 failures in 7 days", { ci: { latest: "passed", failedRuns7d: 2, history: [] } }, 0],
    ["3 failures in 7 days", { ci: { latest: "passed", failedRuns7d: 3, history: [] } }, 2],
    ["failing now and 3 failures", { ci: { latest: "failed", failedRuns7d: 3, history: [] } }, 5],
    ["critical issue at 24 hours", { oldestCriticalIssueHours: 24 }, 0],
    ["critical issue past 24 hours", { oldestCriticalIssueHours: 24.01 }, 3],
    ["dependency PR at 14 days", { oldestDependencyPrDays: 14 }, 0],
    ["dependency PR past 14 days", { oldestDependencyPrDays: 14.01 }, 1],
    ["PR quiet for under 14 days", { stalestPrDays: 13.99 }, 0],
    ["PR quiet for 14 days", { stalestPrDays: 14 }, 1],
    ["no commits for under 30 days", { daysSinceCommit: 29.99 }, 0],
    ["no commits for 30 days", { daysSinceCommit: 30 }, 1],
  ];
  for (const [name, change, expected] of rows) {
    test(`${name} scores ${expected}`, () => assert.equal(total(change), expected));
  }

  test("everything at once scores the maximum of 11", () => {
    const score = total({
      ci: { latest: "failed", failedRuns7d: 9, history: [] },
      oldestCriticalIssueHours: 100,
      oldestDependencyPrDays: 100,
      stalestPrDays: 100,
      daysSinceCommit: 100,
    });
    assert.equal(score, 11);
  });

  test("a dormant patient isn't scored for silence", () => assert.equal(total({ daysSinceCommit: 400 }, true), 0));
});

describe("status", () => {
  const rows = [
    [0, false, "stable"],
    [1, false, "stable"],
    [2, false, "unwell"],
    [3, false, "unwell"],
    [4, false, "deteriorating"],
    [5, false, "deteriorating"],
    [6, false, "critical"],
    [11, true, "critical"],
  ] as const;
  for (const [score, red, expected] of rows) {
    test(`${score} is ${expected}`, () => assert.equal(statusFor(score, red), expected));
  }

  test("a single red is deteriorating, although 3 without one is only unwell", () => {
    const rews = scoreRews({ ...well, ci: { latest: "failed", failedRuns7d: 1, history: [] } });
    assert.ok(rews.complete);
    assert.deepEqual([rews.total, rews.red, rews.status], [3, true, "deteriorating"]);
  });
});

describe("missing observations", () => {
  test("an overdue observation gives no score at all, and says what is missing", () => {
    const rews = scoreRews({ ...well, ci: { latest: "failed", failedRuns7d: 3, history: [] }, stalestPrDays: "overdue" });
    assert.deepEqual(rews, { complete: false, missing: ["stalestPrDays"] });
  });

  test("no CI is reported as not monitored while the rest is still scored", () => {
    const rews = scoreRews({ ...well, ci: "not-monitored", oldestCriticalIssueHours: 48 });
    assert.ok(rews.complete);
    assert.deepEqual([rews.monitored, rews.total], [false, 3]);
  });
});

test("trend compares with the last complete score", () => {
  assert.equal(trend(5, 3), "rising");
  assert.equal(trend(3, 5), "falling");
  assert.equal(trend(3, 3), "steady");
  assert.equal(trend(3, null), null);
});
