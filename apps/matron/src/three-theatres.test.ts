import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { type ForkingHost, TRIO, TrioReport, type TrioRoom, buildPatch } from "@matron/shared";
import { createDrillServer } from "./drill-server.ts";
import { DrillRoom, drillInTheatre } from "./drill.ts";
import { GitHub } from "./github.ts";
import { behindGateway } from "./local/fake-github.ts";
import { ScriptedPlanner } from "./local/scripted-planner.ts";
import { GATEWAY, openTestWard, patientsDir } from "./local/test-ward.ts";
import { operate } from "./operation.ts";
import type { PlanRequest } from "./planning.ts";
import { readFolder } from "./read-folder.ts";
import { runThree } from "./three-trial.ts";
import { TrioTheatre, type TrioRoomOptions } from "./trio-theatre.ts";

let t: Awaited<ReturnType<typeof openTestWard>>;
beforeEach(async () => (t = await openTestWard()));
afterEach(() => t.close());

const source = (patient: string) => readFolder(join(patientsDir, patient));
const limits = { testMs: 20_000, restoreMs: 10_000 };
const open = (change: Partial<TrioRoomOptions> = {}) =>
  new TrioTheatre({ memory: t.ward.memory, theatre: t.ward.theatre, host: t.host, place: "laptop", source, limits, pollMs: 20, ...change });
const rig = (change: Partial<ForkingHost>): ForkingHost => ({
  name: t.host.name, url: () => t.host.url(), checkpoint: (name) => t.host.checkpoint(name), restore: (name) => t.host.restore(name),
  fork: (checkpoint, name) => t.host.fork(checkpoint, name), discard: (name) => t.host.discard(name), ...change,
});
async function run(theatre = open()): Promise<TrioReport> {
  assert.equal(theatre.start({ open: true }).refusal, null);
  await theatre.finished();
  return TrioReport.parse(theatre.report());
}

test("every treatment on the list fits its patient", () => {
  for (const { path, find, replace } of TRIO.treatments) assert.ok(buildPatch(source(TRIO.patient), { edits: [{ path, find, replace }], newFiles: [] }).ok);
});

describe("three theatres at once", () => {
  test("each copy is treated apart, all at the same time, and the only safe one is chosen", async () => {
    const { trio, busy } = await run();
    assert.equal(trio!.step, "done");
    assert.equal(busy, false);
    assert.deepEqual(trio!.before, { passed: 9, total: 10 });
    const [a, b, c] = trio!.rooms as [TrioRoom, TrioRoom, TrioRoom];
    assert.deepEqual([a, b, c].map(({ verdict }) => verdict), ["worse", "better", "worse"]);
    assert.deepEqual([a, b, c].map(({ after }) => after!.passed), [9, 10, 8]);
    assert.match(a.broken.join(), /nobody pays over a penny more/);
    assert.equal(c.broken.length, 2);
    assert.equal(trio!.chosen, "B");
    assert.ok([a, b, c].every(({ identical, discarded }) => identical && discarded));
    // They overlapped: the last to start did so before the first had finished.
    assert.ok(Math.max(...[a, b, c].map(({ startedAt }) => startedAt!)) < Math.min(...[a, b, c].map(({ finishedAt }) => finishedAt!)));
    assert.equal(trio!.untouched, true);
    assert.deepEqual(t.ward.memory.copies(), []);
    assert.equal((await t.ward.theatre.health()).admission, null);
  });

  test("a copy that isn't the same as the original is never treated", async () => {
    const host = rig({ fork: (checkpoint, name) => t.host.fork(name.includes("-a-") ? "clean" : checkpoint, name) });
    const { trio } = await run(open({ host }));
    assert.equal(trio!.step, "failed");
    assert.deepEqual(trio!.rooms.map(({ step }) => step).toSorted(), ["failed", "judged", "judged"]);
    assert.equal(trio!.rooms.find(({ step }) => step === "failed")!.startedAt, null);
  });

  test("a copy that can't be discarded is owned up to, and goes before the next three open", async () => {
    const host = rig({ discard: async (name) => (name.includes("-a-") ? Promise.reject(new Error("no")) : t.host.discard(name)) });
    const { trio } = await run(open({ host }));
    assert.equal(trio!.step, "failed");
    assert.equal(trio!.rooms[0]!.discarded, false);
    assert.equal(t.ward.memory.copies().length, 1);
    assert.equal((await run()).trio!.step, "done");
    assert.deepEqual(t.ward.memory.copies(), []);
  });

  test("copies left by a crash are swept up, unless somebody may be using them", async () => {
    const { memory } = t.ward;
    memory.addCopy("theatre-1-a-left");
    assert.ok(memory.takeLock("round-1", Date.now()));
    await open().sweep();
    assert.equal(memory.copies().length, 1);
    memory.releaseLock("round-1");
    await open().sweep();
    assert.deepEqual(memory.copies(), []);
    assert.ok(memory.takeLock("round-2", Date.now()));
  });

  test("a full platform is a failure, and theatre is clean afterwards", async () => {
    const { trio } = await run(open({ host: rig({ fork: () => Promise.reject(new Error("429")) }) }));
    assert.equal(trio!.step, "failed");
    assert.equal(trio!.chosen, null);
    assert.equal(t.ward.memory.theatreFault("theatre-1"), null);
    assert.equal((await t.ward.theatre.health()).admission, null);
  });

  test("only a copy can be discarded, and never the original", async () => {
    await assert.rejects(t.host.discard("theatre-1"), /isn't a copy/);
  });

  test("shares the lock with drills and rounds, and has a daily limit", async () => {
    const theatre = open({ perDay: 1 });
    const drills = new DrillRoom({ memory: t.ward.memory, theatre: t.ward.theatre, place: "laptop", source, limits });
    theatre.start({ open: true });
    assert.equal(theatre.start({ open: true }).refusal, "in-progress");
    assert.equal(drills.start({ treatment: "round-up" }).refusal, "in-progress");
    assert.ok(drillInTheatre(t.ward.memory, Date.now()));
    await theatre.finished();
    assert.equal(theatre.start({ open: true }).refusal, "limit");
    t.ward.memory.takeLock("a-round", Date.now());
    assert.equal(open().start({ open: true }).refusal, "round");
  });

  test("the service takes one request, and says so if there's only one theatre", async () => {
    const drills = new DrillRoom({ memory: t.ward.memory, theatre: t.ward.theatre, place: "laptop", source, limits });
    const theatre = open();
    for (const [trio, body, expected] of [[theatre, { open: true, code: "1" }, 400], [null, { open: true }, 404], [theatre, { open: true }, 202]] as const) {
      const server = createDrillServer(drills, trio).listen(0, "127.0.0.1");
      await new Promise((resolve) => server.once("listening", resolve));
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/theatres`;
      assert.equal((await fetch(url, { method: "POST", body: JSON.stringify(body) })).status, expected);
      server.close();
      server.closeAllConnections();
    }
    await theatre.finished();
  });
});

const REPO = "ward/patient-mincepie";
const treat = (index: number) => {
  const { diagnosis, path, find, replace } = TRIO.treatments[index]!;
  return { decision: "treat" as const, diagnosis, edits: [{ path, find, replace }], newFiles: [], prTitle: `Treatment ${index}`, prSummary: "Pays the bill in full." };
};

describe("a difficult patient on a real round", () => {
  async function operateOnPie(plans: ConstructorParameters<typeof ScriptedPlanner>[0][string]) {
    const { memory } = t.ward;
    t.fake.addRepo(REPO, source("patient-mincepie"), []);
    const planner = new ScriptedPlanner({ [REPO]: plans });
    t.ward.github = new GitHub({ baseUrl: GATEWAY, fetch: behindGateway([REPO], t.fake.fetch), retryMs: 1 });
    t.ward.planner = planner;
    t.ward.copier = t.host;
    const patient = { ...memory.savePatient({ repo: REPO, bed: 4, status: "active", public: true }), defaultBranch: "main", ciWorkflow: "" };
    memory.openRound("night", t.ward.now());
    const commit = await t.ward.github.headCommit(REPO, "main");
    const admission = await operate(t.ward, patient, "night", { commit, source: await t.ward.github.readSource(REPO, commit) });
    return { admission, requests: planner.requests, treatments: memory.treatments(admission.id) };
  }

  test("when one treatment does harm, she reverses it and tries three at once", async () => {
    const { admission, requests, treatments } = await operateOnPie([treat(0), treat(2), treat(1), { decision: "refer", diagnosis: "Not sure." }]);
    assert.equal(admission.outcome, "RECOVERED");
    assert.match(admission.reason!, /Theatre B/);
    assert.deepEqual(treatments.map(({ verdict }) => verdict), ["worse", "worse", "better", null]);
    assert.ok(admission.evidence!.testsMatch);
    assert.equal(requests.length, 4);
    assert.doesNotMatch(requests[0]!.prompt, /Three treatments/);
    const approaches = requests.slice(1).map(({ prompt }: PlanRequest) => /Yours is "(.*?)"/.exec(prompt)![1]);
    assert.equal(new Set(approaches).size, 3);
    const [pull] = t.fake.state[REPO]!.pulls;
    assert.equal(t.fake.state[REPO]!.pulls.length, 1);
    assert.match(t.fake.read(REPO, pull!.head, "src/bill.ts")!, /guest < odd/);
    assert.deepEqual(t.ward.memory.copies(), []);
  });

  test("when none of the three is any good, it goes to a person, and nothing is kept", async () => {
    const { admission } = await operateOnPie([treat(0), treat(2), treat(2), treat(0)]);
    assert.equal(admission.outcome, "REVERSED");
    assert.equal(t.fake.state[REPO]!.pulls.length, 0);
    assert.match(t.ward.memory.treatments(admission.id).map(({ note }) => note).join(), /same change as Theatre A/);
  });
});

test("three opinions can be tried on a demo patient without GitHub", async () => {
  const planner = new ScriptedPlanner({ "three/pie": [treat(0), treat(1), treat(2)] });
  const record = await runThree({ memory: t.ward.memory, theatre: t.ward.theatre, host: t.host, planner, limits: t.ward.limits, repo: "three/pie", source: source("patient-mincepie"), pollMs: 20 });
  assert.equal(record.chosen, "B");
  assert.equal(record.tokens, 3000);
  assert.equal(record.untouched, true);
});
