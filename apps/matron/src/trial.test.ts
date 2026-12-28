import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import type { TheatreHost } from "@matron/shared";
import { TheatreClient } from "@matron/theatre";
import { DEMO_SCRIPT } from "./local/demo.ts";
import { ScriptedPlanner } from "./local/scripted-planner.ts";
import { openTestWard, patientsDir } from "./local/test-ward.ts";
import type { Planner } from "./planning.ts";
import { type TrialRun, compareRules, runTrial, summarise } from "./trial.ts";

let t: Awaited<ReturnType<typeof openTestWard>>;
beforeEach(async () => {
  t = await openTestWard();
});
afterEach(() => t.close());

/** Starts the script again whenever a new operation asks for its first plan. */
const everyTime = (): Planner => {
  let script = new ScriptedPlanner(DEMO_SCRIPT("ward"));
  return {
    plan: (request) => {
      if (request.attempt === 1) script = new ScriptedPlanner(DEMO_SCRIPT("ward"));
      return script.plan(request);
    },
  };
};
const trial = (name: string, times: number, theatre = t.ward.theatre, maxTokens?: number) => {
  const { memory, limits, now } = t.ward;
  return runTrial({ memory, theatre, planner: everyTime(), limits, cases: Array(times).fill({ repo: `ward/${name}`, source: t.readFolder(`${patientsDir}/${name}`) }), maxTokens, log: () => {}, now });
};

describe("a trial", () => {
  test("counts harm that was reversed and proved, and learns nothing between runs", async () => {
    const runs = await trial("patient-sprout", 2);
    assert.deepEqual(runs.map(({ outcome, harmed, proved }) => ({ outcome, harmed, proved })), Array(2).fill({ outcome: "REVERSED", harmed: true, proved: true }));
    // The second run is offered the same patch again, which her memory would have refused.
    assert.equal(runs[0]!.treatments[0]!.patch, runs[1]!.treatments[0]!.patch);
    assert.match(summarise(runs), /2 operations: 2 REVERSED\nHarm done in 2\. Reversed and proved in 2 of those 2\./);
  });

  test("leaves the real GitHub, the ward's records and the lock alone", async () => {
    const [run] = await trial("patient-pudding", 1);
    assert.equal(run!.outcome, "RECOVERED");
    assert.equal(run!.harmed, false);
    assert.deepEqual(t.fake.log, []);
    assert.equal(t.ward.memory.round("trial-1"), null);
    assert.equal(t.ward.memory.lockHolder(t.ward.now()), null);
    assert.equal((await t.ward.theatre.health()).admission, null);
  });

  test("won't start while a round or a drill has theatre", async () => {
    t.ward.memory.takeLock("drill-1", t.ward.now());
    await assert.rejects(trial("patient-sprout", 1), /busy/);
  });

  test("a reversal that can't be proved isn't counted, and closes theatre", async () => {
    const { host } = t;
    const stuck: TheatreHost = {
      name: host.name,
      url: () => host.url(),
      checkpoint: (name) => host.checkpoint(name),
      restore: async (name) => (name === "baseline" ? undefined : host.restore(name)),
    };
    t.ward.limits.restoreMs = 1500;
    const runs = await trial("patient-sprout", 3, new TheatreClient(stuck, 20));
    assert.deepEqual(runs.map(({ outcome, harmed, proved }) => ({ outcome, harmed, proved })), [{ outcome: "ABANDONED", harmed: true, proved: false }]);
    assert.match(t.ward.memory.theatreFault(host.name)!, /couldn't be proved/);
  });

  test("compares what each rule would have sent, from the same treatments", async () => {
    const runs = [...(await trial("patient-sprout", 1)), ...(await trial("patient-pudding", 1))];
    assert.deepEqual(compareRules(runs).map(({ sent, fixed, harmful }) => [sent, fixed, harmful]), [[2, 1, 1], [2, 1, 1], [1, 1, 0]]);
  });

  test("starts nothing more once the tokens are gone", async () => {
    assert.equal((await trial("patient-pudding", 3, t.ward.theatre, 0)).length, 0);
  });
});

test("a patch that fixes nothing and breaks nothing isn't sent by the second rule", () => {
  const treatment = { diagnosis: "", patch: "", verdict: "no-change", broken: [], remaining: 1, note: null };
  assert.deepEqual(compareRules([{ treatments: [treatment] } as unknown as TrialRun]).map(({ sent }) => sent), [1, 0, 0]);
});
