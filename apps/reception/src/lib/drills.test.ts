import assert from "node:assert/strict";
import { test } from "node:test";
import { DrillReport, type DrillRequest } from "@matron/shared";
import { DRILL_LIMITS, DrillDesk } from "./drills.ts";

const report = (change: Partial<DrillReport> = {}): DrillReport => ({
  place: "sprites", busy: false, refusal: null, drill: null, tally: { drills: 0, worse: 0, putBack: 0, failed: 0, slipped: 0 }, ...change,
});

function openDesk(answer: () => Response, saved: DrillReport | null = null) {
  const calls: string[] = [];
  let now = 0;
  const store = { report: saved };
  const desk = new DrillDesk<DrillRequest, DrillReport>({
    matron: "http://drills.test",
    path: "/drills",
    parse: (value): DrillReport => DrillReport.parse(value),
    saved: { read: () => store.report, write: (next) => (store.report = next) },
    now: () => now,
    fetch: (async (_url: string, init: RequestInit) => (calls.push(init.method!), answer())) as unknown as typeof fetch,
  });
  return { desk, calls, store, pass: (ms: number) => (now += ms) };
}

test("looking at the page never wakes Matron unless a drill is under way", async () => {
  const quiet = openDesk(() => Response.json(report()), report({ tally: { drills: 3, worse: 2, putBack: 3, failed: 0, slipped: 0 } }));
  assert.equal((await quiet.desk.look()).report!.tally.drills, 3);
  assert.deepEqual(quiet.calls, []);

  const busy = openDesk(() => Response.json(report({ busy: true })), report({ busy: true }));
  await Promise.all([busy.desk.look(), busy.desk.look(), busy.desk.look()]);
  assert.deepEqual(busy.calls, ["GET"]);
  busy.pass(DRILL_LIMITS.freshMs);
  await busy.desk.look();
  assert.deepEqual(busy.calls, ["GET", "GET"]);
});

test("a visitor's refused requests don't use up their goes, and started ones do", async () => {
  let refusal: DrillReport["refusal"] = "in-progress";
  const { desk, calls, store, pass } = openDesk(() => Response.json(report({ refusal }), { status: refusal ? 409 : 202 }));
  for (let i = 0; i < 9; i++) assert.equal((await desk.start("ada", { treatment: "round-up" })).report!.refusal, "in-progress");
  assert.equal(store.report!.refusal, null, "one visitor's refusal isn't shown to the next");
  refusal = null;
  for (let i = 0; i < DRILL_LIMITS.perVisitor; i++) assert.equal((await desk.start("ada", { treatment: "round-up" })).state, "open");
  const before = calls.length;
  assert.equal((await desk.start("ada", { treatment: "round-up" })).state, "enough");
  assert.equal(calls.length, before);
  assert.equal((await desk.start("grace", { treatment: "round-up" })).state, "open");
  pass(DRILL_LIMITS.visitorWindowMs);
  assert.equal((await desk.start("ada", { treatment: "round-up" })).state, "open");
});

test("trouble is said out loud, and the last result stays up", async () => {
  const last = report({ tally: { drills: 1, worse: 1, putBack: 1, failed: 0, slipped: 0 } });
  for (const answer of [() => new Response("no", { status: 403 }), () => Response.json({ secret: "x" }), () => { throw new TypeError("gone"); }]) {
    assert.deepEqual(await openDesk(answer, last).desk.start("ada", { treatment: "round-up" }), { state: "unreachable", report: last });
  }
  const nowhere = new DrillDesk<DrillRequest, DrillReport>({ matron: null, path: "/drills", parse: (value): DrillReport => DrillReport.parse(value), saved: { read: () => last, write: () => {} } });
  assert.deepEqual(await nowhere.start("ada", { treatment: "round-up" }), { state: "closed", report: null });
});
