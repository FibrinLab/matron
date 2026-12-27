import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { BoardSnapshot, type PublicBed } from "@matron/shared";
import { BoardFeed } from "./board-feed.ts";
import { openTestWard } from "./local/test-ward.ts";
import { runRound } from "./round.ts";
import { buildSnapshot } from "./snapshot.ts";

let t: Awaited<ReturnType<typeof openTestWard>>;
let frames: BoardSnapshot[];
beforeEach(async () => {
  t = await openTestWard();
  frames = [];
  t.ward.board = new BoardFeed(async (restoring) => void frames.push(snap(restoring)));
});
afterEach(() => t.close());

const snap = (restoring = false) =>
  // Parsing proves that it's exactly what Reception accepts.
  BoardSnapshot.parse(buildSnapshot(t.ward.memory, t.patients, { mode: "rehearsal", theatre: "theatre-1", restoring, now: t.ward.now() }));
const round = () => runRound(t.ward, t.patients, { timezone: "Europe/London", voice: null, gateway: { baseUrl: "https://gateway.test", fetch: t.gateway } });
const bed = (snapshot: BoardSnapshot, number: number) => snapshot.beds.find((each) => each.bed === number) as PublicBed;

test("an empty ward is a valid board", () => {
  const board = snap();
  assert.equal(board.round, null);
  assert.deepEqual(board.beds.map(({ status }) => status), ["waiting", "waiting", "waiting"]);
});

test("the board follows a round as it happens, including the harm and the reversal", async () => {
  await round();
  const story = frames.map((frame) => bed(frame, 3).note).filter((note, i, all) => note !== all[i - 1]);
  assert.deepEqual(story, [
    "I haven't got to this one yet.",
    "I have my eye on this one. It knows what it did.",
    "Off to theatre. Nobody panic.",
    "Baseline taken, so I'll know if I make it worse. Claude is reading the notes.",
    "We have a diagnosis. Whether it's right is another matter.",
    "Treatment is going in. Don't hover.",
    "I've made this worse. I'm putting it back.",
    "Treatment is going in. Don't hover.",
    "We have a diagnosis. Whether it's right is another matter.",
    "I made this worse. I have put it back as I found it. It needs a human, and I need a biscuit.",
  ]);
  assert.deepEqual([...new Set(frames.map((frame) => frame.theatre.light))].sort(), ["IN USE", "RESTORING", "VACANT"]);

  const last = frames.at(-1)!;
  assert.equal(last.theatre.light, "VACANT");
  assert.deepEqual(bed(last, 3).operation!.reversal, { restarted: true, markerGone: true, sourceMatches: true, testsMatch: true });
  assert.deepEqual(bed(last, 3).operation!.attempts[0]!.after, { passed: 3, total: 4 });
  assert.equal(bed(last, 2).link!.kind, "pull");
  assert.deepEqual(bed(last, 2).ecg, ["passed", "failed", "failed", "failed"]);
  assert.deepEqual(last.handover!.entries.map((entry) => entry.bed), [2, 3]);
});

describe("private patients", () => {
  test("nothing leaks but a bed and a status, at any point in a round", async () => {
    for (const patient of t.patients) if (patient.bed === 3) patient.public = false;
    await round();
    for (const frame of frames) {
      assert.deepEqual(Object.keys(frame.beds[2]!).sort(), ["bed", "private", "status"]);
      assert.doesNotMatch(JSON.stringify(frame), /sprout|kitchen|shopping/i);
    }
    assert.deepEqual(frames.at(-1)!.handover!.entries.map((entry) => entry.bed), [2]);
  });

  test("test output never reaches the board, even for public patients", async () => {
    await round();
    assert.doesNotMatch(JSON.stringify(frames), /strictly equal|logTail|!==|test\.ts/);
  });
});

test("a board that is down doesn't stop the round", async () => {
  t.ward.board = new BoardFeed(() => Promise.reject(new Error("no board")));
  assert.equal((await round()).status, "finished");
});
