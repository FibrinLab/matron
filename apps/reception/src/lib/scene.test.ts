import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { BoardSnapshot, PublicBed, Trio, TrioRoom } from "@matron/shared";
import { sayings } from "./sayings.ts";
import { CAT, CROSS, FACES, HEADS, INSPECTOR, PALETTE, RAT, SURGEONS, TICK } from "./scene-art.ts";
import { type Mood, sceneModel } from "./scene-model.ts";
import { WHEEL_TICKS, drawTrio, trioHeight, trioScene } from "./trio-scene.ts";
import { type Pen, bedBoxes, drawScene, layoutFor, step, whereMatronBelongs } from "./scene.ts";

const patient = (bed: number, change: Partial<PublicBed> = {}): PublicBed => ({
  private: false, bed, repo: `ward/patient-${["tinsel", "pudding", "sprout"][bed - 1] ?? "other"}`, status: "stable", total: 0, trend: null, findings: [],
  monitored: true, lastKnown: null, ecg: [], note: `Note ${bed}.`, link: null, operation: null, ...change,
});
const operation = (outcome: NonNullable<PublicBed["operation"]>["outcome"], change = {}): PublicBed["operation"] => ({ state: outcome ? "CLOSED" : "TREATED", outcome, attempts: [], reversal: null, ...change });
const board = (change: Partial<BoardSnapshot> = {}): BoardSnapshot => ({
  mode: "live", updatedAt: 0, round: { id: "2026-12-28", status: "finished", startedAt: 0 }, theatre: { light: "VACANT", bed: null },
  beds: [patient(1), patient(2), patient(3)], handover: null, ...change,
});
const running = { id: "2026-12-28", status: "running", startedAt: 0 } as const;

describe("the picture follows the board", () => {
  test("Matron goes where the work is", () => {
    const at = (change: Partial<BoardSnapshot>) => sceneModel(board(change)).matron;
    assert.deepEqual(at({}), { room: "office", bed: null });
    assert.deepEqual(at({ round: running, beds: [patient(1), patient(2, { status: "waiting" }), patient(3, { status: "waiting" })] }), { room: "ward", bed: 2 });
    assert.deepEqual(at({ round: running, beds: [patient(1), patient(2, { status: "deteriorating", operation: operation("RECOVERED") }), patient(3, { status: "critical" })] }), { room: "ward", bed: 3 });
    assert.deepEqual(at({ round: running, theatre: { light: "IN USE", bed: 2 } }), { room: "theatre", bed: null });
    assert.deepEqual(sceneModel(null).matron.room, "office");
  });

  test("a patient on the table isn't also in bed", () => {
    const model = sceneModel(board({ round: running, theatre: { light: "RESTORING", bed: 3 } }));
    assert.equal(model.onTable!.bed, 3);
    assert.deepEqual(model.patients.map(({ away }) => away), [false, false, true]);
  });

  test("patients look the way the board says they are", () => {
    const looks = (change: Partial<PublicBed>): Mood => sceneModel(board({ beds: [patient(1, change)] })).patients[0]!.who!.mood;
    assert.equal(looks({}), "asleep");
    assert.equal(looks({ status: "critical" }), "poorly");
    assert.equal(looks({ status: "obs overdue" }), "unseen");
    assert.equal(looks({ status: "deteriorating", operation: operation("RECOVERED") }), "mended");
    assert.equal(looks({ status: "deteriorating", operation: operation("REVERSED") }), "plastered");
    assert.equal(looks({ status: "deteriorating", operation: operation("REFERRED") }), "poorly");
  });

  test("a private patient is only a pair of curtains", () => {
    assert.deepEqual(sceneModel(board({ beds: [{ private: true, bed: 1, status: "critical" }] })).patients, [{ bed: 1, who: null, away: false }]);
  });
});

describe("the drawing", () => {
  test("every sprite uses known colours, and heads and faces line up", () => {
    for (const art of [CAT, RAT, INSPECTOR, TICK, CROSS, ...Object.values(SURGEONS), ...Object.values(HEADS), ...Object.values(FACES)]) {
      assert.ok(art.every((row) => row.length === art[0]!.length), art.join("\n"));
      for (const pixel of art.join("").replaceAll(" ", "")) assert.ok(PALETTE[pixel], `no colour for ${pixel}`);
    }
    for (const art of [...Object.values(HEADS), ...Object.values(FACES)]) assert.equal(art[0]!.length, 13);
  });

  test("it draws at any size, in any state, without a fraction of a pixel or an unknown number", () => {
    const states = [null, board(), board({ beds: [] }), board({ beds: Array.from({ length: 30 }, (_, bed) => patient(bed + 1, { status: "critical", total: 11 })) }),
      board({ beds: [{ private: true, bed: 1, status: "stable" }, patient(2, { monitored: false }), patient(3, { status: "obs overdue", total: null })] }),
      ...(["IN USE", "RESTORING", "OUT OF SERVICE"] as const).map((light) => board({ round: running, theatre: { light, bed: 2 } }))];
    for (const width of [150, 187, 299, 300, 413]) {
      const layout = layoutFor(width);
      for (const state of states) {
        const model = sceneModel(state);
        const pen: Pen = {
          fillStyle: "", globalAlpha: 1, clearRect: () => {},
          fillRect: (...box) => assert.ok(box.every(Number.isInteger), `${box}`),
        };
        for (const tick of [0, 7, 131]) drawScene(pen, layout, model, { ...whereMatronBelongs(layout, model, tick), left: tick > 0, walking: tick > 0 }, [["k"], ["k"]], tick);
        assert.equal(pen.globalAlpha, 1);
      }
    }
  });

  test("Matron always gets there, whichever room she starts in", () => {
    for (const width of [150, 195, 413]) {
      const layout = layoutFor(width);
      for (const room of ["ward", "theatre", "office"] as const) {
        for (const model of [sceneModel(board()), sceneModel(board({ round: running, theatre: { light: "IN USE", bed: 1 } })), sceneModel(board({ round: running, beds: [patient(1, { status: "waiting" })] }))]) {
          const target = whereMatronBelongs(layout, model, 0);
          let actor = { room, x: layout.rooms[room].x, left: false, walking: false } as Parameters<typeof step>[0];
          for (let steps = 0; steps < 600 && (actor.walking || steps === 0); steps++) actor = step(actor, target, layout);
          assert.deepEqual([actor.room, actor.x, actor.walking], [target.room, target.x, false]);
        }
      }
    }
  });

  test("beds stay inside the ward", () => {
    const layout = layoutFor(195);
    const { ward } = layout.rooms;
    const boxes = bedBoxes(layout, sceneModel(board({ beds: Array.from({ length: 12 }, (_, bed) => patient(bed + 1)) })).patients);
    assert.ok(boxes.length > 0 && boxes.every(({ x, w }) => x >= ward.x && x + w <= ward.x + ward.w));
  });
});

describe("three theatres", () => {
  const room = (letter: "A" | "B" | "C", change: Partial<TrioRoom> = {}): TrioRoom => ({ letter, step: "waiting", identical: null, startedAt: null, finishedAt: null, after: null, verdict: null, fixed: [], broken: [], changedLines: 1, discarded: false, ...change });
  const trio = (change: Partial<TrioRoom>, chosen: Trio["chosen"] = null): Trio => ({ id: "x", startedAt: 0, finishedAt: null, step: "treating", before: null, rooms: [room("A", change), room("B", change), room("C", change)], chosen, untouched: null });

  test("the picture says what the report says", () => {
    assert.deepEqual(trioScene("mincepie", null).rooms.map(({ look }) => look), ["dark", "dark", "dark"]);
    const judged = trioScene("mincepie", trio({ step: "judged", verdict: "worse", discarded: true }, "B"));
    assert.deepEqual(judged.rooms.map(({ look, gone, chosen }) => [look, gone, chosen]), [["worse", true, false], ["worse", true, true], ["worse", true, false]]);
  });

  test("it draws in whole pixels and inside its frame, at any size and in any state", () => {
    const states = [null, ...(["waiting", "copying", "ready", "treating", "failed"] as const).map((step) => trio({ step })), ...(["better", "worse", "no-change"] as const).flatMap((verdict) => [trio({ step: "judged", verdict }), trio({ step: "judged", verdict, discarded: true }, "B")])];
    for (const width of [150, 187, 413]) for (const state of states) for (const wheeled of [0, 9, 20, WHEEL_TICKS]) {
      const pen: Pen = { fillStyle: "", globalAlpha: 1, clearRect: () => {}, fillRect: (x, y, w, h) => assert.ok([x, y, w, h].every(Number.isInteger) && x >= 0 && y >= 0 && x + w <= width && y + h <= trioHeight, `${[x, y, w, h]} at ${width}`) };
      drawTrio(pen, width, trioScene("mincepie", state), MATRON_SIZED, wheeled, wheeled * 3);
    }
  });
});
const MATRON_SIZED = Array<string>(26).fill("k".repeat(16));

describe("what Matron says first", () => {
  const first = (change: Partial<BoardSnapshot>) => sayings(board(change))[0]!.text;

  test("the news comes before her opinions, and harm is owned up to", () => {
    const harmed = operation("REVERSED", { attempts: [{ diagnosis: "", verdict: "worse", before: null, after: null }] });
    assert.match(first({ beds: [patient(1), patient(2, { operation: operation("RECOVERED") }), patient(3, { operation: harmed })] }), /3 patients seen\. 1 treated.* 1 made worse, by me, and put back/);
    assert.match(first({}), /Nobody needed an operation/);
    assert.match(first({ round: running }), /doing my round/);
    assert.match(first({ round: { ...running, status: "stopped" } }), /safety check failed/);
    assert.match(sayings(null)[0]!.text, /haven't done my round/);
  });

  test("private patients are counted and not discussed", () => {
    const said = sayings(board({ beds: [{ private: true, bed: 1, status: "critical" }, patient(2)] }));
    assert.match(said[0]!.text, /^2 patients/);
    assert.equal(said.filter(({ about }) => /Bed 1/.test(about)).length, 0);
    assert.equal(said[1]!.text, "Note 2.");
  });
});
