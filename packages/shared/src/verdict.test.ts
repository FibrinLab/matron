import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SuiteRun, TestStatus } from "./results.ts";
import { judge, matchesBaseline, readBaseline } from "./verdict.ts";

function run(tests: Record<string, TestStatus>, change: Partial<SuiteRun> = {}): SuiteRun {
  const failed = Object.values(tests).includes("failed");
  return {
    ran: true,
    exitCode: failed ? 1 : 0,
    durationMs: 1,
    tests: Object.entries(tests).map(([id, status]) => ({ id, status })),
    logTail: "",
    ...change,
  };
}

const sick = run({ a: "passed", b: "passed", target: "failed" });
const baseline = readBaseline(sick, sick);
const verdict = (after: SuiteRun) => judge(baseline, after).verdict;

describe("verdict", () => {
  test("fixing the target and losing nothing is better", () => {
    assert.equal(verdict(run({ a: "passed", b: "passed", target: "passed" })), "better");
  });

  test("fixing one and breaking one is worse", () => {
    const result = judge(baseline, run({ a: "failed", b: "passed", target: "passed" }));
    assert.deepEqual(result, { verdict: "worse", broken: ["a"], fixed: ["target"], remaining: [] });
  });

  test("a suite that no longer runs is worse", () => {
    assert.equal(verdict(run({}, { ran: false, exitCode: null })), "worse");
  });

  test("nothing changing is no change", () => assert.equal(verdict(sick), "no-change"));

  test("fixing only some targets is no change", () => {
    const two = run({ a: "passed", t1: "failed", t2: "failed" });
    const after = run({ a: "passed", t1: "passed", t2: "failed" });
    assert.equal(judge(readBaseline(two, two), after).verdict, "no-change");
  });

  test("a deleted, skipped or to-do target is never better", () => {
    assert.equal(verdict(run({ a: "passed", b: "passed" })), "no-change");
    assert.equal(verdict(run({ a: "passed", b: "passed", target: "skipped" })), "no-change");
    assert.equal(verdict(run({ a: "passed", b: "passed", target: "todo" })), "no-change");
  });

  test("a passing test that is deleted or skipped is worse", () => {
    assert.equal(verdict(run({ b: "passed", target: "passed" })), "worse");
    assert.equal(verdict(run({ a: "skipped", b: "passed", target: "passed" })), "worse");
  });

  test("all tests passing with an error exit is not better", () => {
    assert.equal(verdict(run({ a: "passed", b: "passed", target: "passed" }, { exitCode: 1 })), "no-change");
  });

  test("with nothing to fix there is nothing to be better at", () => {
    const healthy = run({ a: "passed" });
    assert.equal(judge(readBaseline(healthy, healthy), healthy).verdict, "no-change");
  });

  test("two tests with one ID only pass if both do", () => {
    const after = run({ a: "passed", b: "passed", target: "passed" });
    after.tests.push({ id: "a", status: "failed" });
    assert.equal(verdict(after), "worse");
  });
});

describe("flaky tests", () => {
  const flaky = readBaseline(
    run({ a: "passed", wobble: "passed", target: "failed" }),
    run({ a: "passed", wobble: "failed", target: "failed" }),
  );

  test("are named and kept out of targets and passing", () => {
    assert.deepEqual(flaky, { targets: ["target"], passing: ["a"], flaky: ["wobble"] });
  });

  test("neither block a recovery nor count as harm", () => {
    assert.equal(judge(flaky, run({ a: "passed", wobble: "failed", target: "passed" })).verdict, "better");
  });

  test("a test seen in only one run is flaky", () => {
    assert.deepEqual(readBaseline(run({ a: "passed" }), run({})).flaky, ["a"]);
  });
});

describe("proving a reversal", () => {
  test("matches when results are the baseline again", () => assert.ok(matchesBaseline(baseline, sick)));

  test("ignores flaky tests", () => {
    const flaky = readBaseline(run({ a: "passed", w: "passed" }), run({ a: "passed", w: "failed" }));
    assert.ok(matchesBaseline(flaky, run({ a: "passed", w: "failed" })));
    assert.ok(matchesBaseline(flaky, run({ a: "passed", w: "passed" })));
  });

  test("fails on any difference, even an improvement", () => {
    assert.ok(!matchesBaseline(baseline, run({ a: "passed", b: "passed", target: "passed" })));
    assert.ok(!matchesBaseline(baseline, run({ a: "passed", target: "failed" })));
    assert.ok(!matchesBaseline(baseline, run({}, { ran: false })));
  });
});
