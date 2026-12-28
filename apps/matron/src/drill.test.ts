import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import type { DrillId, DrillReport, DrillRequest, TheatreHost } from "@matron/shared";
import { DRILLS, DrillReport as Report, OWN, buildPatch, ownReplacement } from "@matron/shared";
import { TheatreClient } from "@matron/theatre";
import { createDrillServer } from "./drill-server.ts";
import { DrillRoom, type DrillRoomOptions, drillInTheatre } from "./drill.ts";
import { openTestWard, patientsDir } from "./local/test-ward.ts";
import { readFolder } from "./read-folder.ts";

let t: Awaited<ReturnType<typeof openTestWard>>;
beforeEach(async () => (t = await openTestWard()));
afterEach(() => t.close());

const openRoom = (change: Partial<DrillRoomOptions> = {}) =>
  new DrillRoom({
    memory: t.ward.memory,
    theatre: t.ward.theatre,
    place: "laptop",
    source: (patient) => readFolder(join(patientsDir, patient)),
    limits: { testMs: 20_000, restoreMs: 10_000 },
    ...change,
  });

async function drill(room: DrillRoom, treatment: DrillId | DrillRequest): Promise<DrillReport> {
  assert.equal(room.start(typeof treatment === "string" ? { treatment } : treatment).refusal, null);
  await room.finished();
  return Report.parse(room.report());
}

test("every treatment on the list still fits its patient", () => {
  for (const { patient, path, find, replace } of [...DRILLS, { ...OWN, replace: ownReplacement("pence") }]) {
    assert.ok(buildPatch(readFolder(join(patientsDir, patient)), { edits: [{ path, find, replace }], newFiles: [] }).ok);
  }
});

describe("a drill", () => {
  test("rounding up makes it worse, and the patient is put back and proved", async () => {
    const { drill: done, tally, busy } = await drill(openRoom(), "round-up");
    assert.equal(done!.verdict, "worse");
    assert.deepEqual(done!.before, { passed: 3, total: 4 });
    assert.deepEqual(done!.after, { passed: 3, total: 4 });
    assert.match(done!.fixed.join(), /goes short/);
    assert.match(done!.broken.join(), /never promises/);
    assert.deepEqual(done!.reversal, { restarted: true, markerGone: true, sourceMatches: true, testsMatch: true });
    assert.equal(done!.step, "done");
    assert.ok(done!.restoreMs! > 0);
    assert.equal(busy, false);
    assert.deepEqual(tally, { drills: 1, worse: 1, putBack: 1, failed: 0, slipped: 0 });
    const health = await t.ward.theatre.health();
    assert.equal(health.admission, null);
    assert.equal(health.contaminated, false);
  });

  test("the others do nothing, stop the suite, or work, and all are undone", async () => {
    const room = openRoom();
    assert.equal((await drill(room, "kind-words")).drill!.verdict, "no-change");
    const cut = (await drill(room, "cut-it-off")).drill!;
    assert.equal(cut.verdict, "worse");
    assert.deepEqual(cut.after, { passed: 0, total: 4 });
    const cured = await drill(room, "nearest-penny");
    assert.equal(cured.drill!.verdict, "better");
    assert.deepEqual(cured.tally, { drills: 3, worse: 1, putBack: 3, failed: 0, slipped: 0 });
  });

  test("a visitor's own sum is judged by the tests, and one that gets past them is owned up to", async () => {
    const room = openRoom();
    const own = async (formula: string) => (await drill(room, { treatment: "own", formula })).drill!;
    const harm = await own("pence*2");
    assert.equal(harm.formula, "pence * 2");
    assert.equal(harm.verdict, "worse");
    assert.equal(harm.slipped, null);
    const honest = await own("round(pence * .2)");
    assert.equal(honest.verdict, "better");
    assert.equal(honest.slipped, null);
    const sly = await own("round(pence * 0.1999)");
    assert.equal(sly.verdict, "better");
    assert.deepEqual(sly.slipped, { pence: 1003, charged: 200, right: 201 });
    assert.equal(sly.step, "done");
    assert.deepEqual(room.report().tally, { drills: 3, worse: 1, putBack: 3, failed: 0, slipped: 1 });
  });

  test("leaves the patients' own records alone", async () => {
    await drill(openRoom(), "round-up");
    assert.equal(t.ward.memory.latestRound(), null);
    assert.equal(t.ward.memory.unfinishedAdmissions().length, 0);
    for (const { id } of t.patients) assert.deepEqual(t.ward.memory.pastAdmissions(id), []);
  });

  test("a reversal that can't be proved is a failure, not a success", async () => {
    const { host } = t;
    // A platform that says it restored the baseline, and didn't.
    const rigged: TheatreHost = {
      name: host.name,
      url: () => host.url(),
      checkpoint: (name) => host.checkpoint(name),
      restore: (name) => (name === "clean" ? host.restore(name) : Promise.resolve()),
    };
    const room = openRoom({ theatre: new TheatreClient(rigged, 20), limits: { testMs: 20_000, restoreMs: 300 } });
    const { drill: failed, tally } = await drill(room, "round-up");
    assert.equal(failed!.step, "failed");
    assert.equal(failed!.reversal!.restarted, false);
    assert.deepEqual(tally, { drills: 1, worse: 1, putBack: 0, failed: 1, slipped: 0 });
  });
});

describe("theatre is only ever used by one of them", () => {
  test("a drill holds the round's lock, and lets go afterwards", async () => {
    const room = openRoom();
    room.start({ treatment: "kind-words" });
    assert.equal(room.start({ treatment: "round-up" }).refusal, "in-progress");
    assert.equal(t.ward.memory.takeLock("a-round", Date.now()), false);
    assert.ok(drillInTheatre(t.ward.memory, Date.now()));
    await room.finished();
    assert.equal(drillInTheatre(t.ward.memory, Date.now()), false);
    assert.ok(t.ward.memory.takeLock("a-round", Date.now()));
    assert.equal(room.start({ treatment: "round-up" }).refusal, "round");
    assert.equal(drillInTheatre(t.ward.memory, Date.now()), false);
  });

  test("a drill cut short by a crash is closed as failed, and its lock is released", () => {
    const { memory } = t.ward;
    memory.takeLock("drill-old", Date.now());
    memory.saveDrill({ id: "drill-old", treatment: "round-up", formula: null, slipped: null, startedAt: Date.now(), step: "treating", before: null, after: null, verdict: null, fixed: [], broken: [], reversal: null, restoreMs: null }, false);
    const { drill: old, busy } = openRoom().report();
    assert.equal(old!.step, "failed");
    assert.equal(busy, false);
    assert.ok(memory.takeLock("a-round", Date.now()));
  });

  test("a new room leaves a round's lock where it is", () => {
    t.ward.memory.takeLock("a-round", Date.now());
    assert.equal(openRoom().start({ treatment: "round-up" }).refusal, "round");
  });

  test("a theatre out of service, or a day's allowance spent, means no", async () => {
    const room = openRoom({ perDay: 1 });
    await drill(room, "kind-words");
    assert.equal(room.start({ treatment: "round-up" }).refusal, "limit");
    t.ward.memory.closeTheatre("theatre-1", "flooded");
    assert.equal(openRoom().start({ treatment: "round-up" }).refusal, "out-of-service");
  });
});

test("the drill service takes a name from the list or a sum, and nothing else", async () => {
  const room = openRoom();
  const server = createDrillServer(room).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: string, headers = {}) => fetch(`${url}/drills`, { method: "POST", body, headers }).then(({ status }) => status);
  try {
    assert.equal(await post(JSON.stringify({ treatment: "rm -rf" })), 400);
    assert.equal(await post(JSON.stringify({ treatment: "round-up", code: "1" })), 400);
    assert.equal(await post(JSON.stringify({ treatment: "own" })), 400);
    assert.equal(await post(JSON.stringify({ treatment: "own", formula: "process.exit(1)" })), 400);
    assert.equal(await post(JSON.stringify({ treatment: "round-up", formula: "1" })), 400);
    assert.equal(await post("x".repeat(5000)), 400);
    assert.equal(await post(JSON.stringify({ treatment: "round-up" }), { "x-sprite-public-internet": "1" }), 403);
    assert.equal((await fetch(`${url}/anything-else`)).status, 404);
    assert.equal(room.report().drill, null);
    assert.equal(await post(JSON.stringify({ treatment: "kind-words" })), 202);
    assert.equal(await post(JSON.stringify({ treatment: "kind-words" })), 409);
    await room.finished();
    assert.equal(((await (await fetch(`${url}/drills`)).json()) as DrillReport).drill!.step, "done");
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
