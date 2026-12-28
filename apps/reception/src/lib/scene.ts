// Draws the cutaway hospital: a ward, a theatre, Matron's office, and a basement nobody has looked in.
import { CAT, DIGITS, FACES, HEADS, INSPECTOR, PALETTE, RAT } from "./scene-art.ts";
import type { SceneModel, ScenePatient } from "./scene-model.ts";

type Box = { x: number; y: number; w: number; h: number };
export type RoomName = "ward" | "theatre" | "office";
export type Layout = { width: number; height: number; roof: number; rooms: Record<RoomName, Box>; basement: Box };
export type Actor = { room: RoomName; x: number; left: boolean; walking: boolean };
/** The little of a canvas that this needs. */
export interface Pen {
  fillStyle: unknown;
  globalAlpha: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
}

const ROOF = 18;
const ROOM = 60;
const WALL = 3;
const BASEMENT = 22;
const MATRON_WIDTH = 16;
/** Below this, the theatre and the office go under the ward and not beside it. */
const ONE_FLOOR = 300;

export function layoutFor(width: number): Layout {
  const inner = width - WALL * 2;
  const across = width >= ONE_FLOOR;
  const ward = across ? Math.round(inner * 0.48) : inner;
  const half = Math.floor((inner - (across ? ward + WALL * 2 : WALL)) / 2);
  const second = across ? ROOF : ROOF + ROOM + WALL;
  const left = across ? WALL + ward + WALL : WALL;
  const bottom = second + ROOM + WALL;
  return {
    width,
    height: bottom + BASEMENT + WALL,
    roof: ROOF,
    rooms: {
      ward: { x: WALL, y: ROOF, w: ward, h: ROOM },
      theatre: { x: left, y: second, w: half, h: ROOM },
      office: { x: left + half + WALL, y: second, w: width - WALL - (left + half + WALL), h: ROOM },
    },
    basement: { x: WALL, y: bottom, w: inner, h: BASEMENT },
  };
}

/** Every bed that fits gets a place. A bed is 34 wide, and 8 beds is a full ward. */
export function bedBoxes({ rooms: { ward } }: Layout, patients: ScenePatient[]): (Box & { bed: number })[] {
  const fits = Math.min(patients.length, Math.floor(ward.w / 38), 8);
  const each = Math.floor(ward.w / Math.max(fits, 1));
  return patients.slice(0, fits).map(({ bed }, index) => ({ bed, x: ward.x + each * index, y: ward.y + 8, w: each, h: ward.h - 8 }));
}

/** Where Matron ought to be standing. `idle` moves her about a room she has no particular business in. */
export function whereMatronBelongs(layout: Layout, model: SceneModel, idle: number): { room: RoomName; x: number } {
  const { room, bed } = model.matron;
  const box = layout.rooms[room];
  const at = bed === null ? undefined : bedBoxes(layout, model.patients).find((each) => each.bed === bed);
  if (at) return { room, x: at.x + at.w - MATRON_WIDTH - 1 };
  if (room === "theatre") return { room, x: box.x + box.w - MATRON_WIDTH - 5 };
  const stops = [0.62, 0.3, 0.75, 0.45];
  return { room, x: Math.round(box.x + 2 + (box.w - MATRON_WIDTH - 4) * stops[idle % stops.length]!) };
}

/** One step, or two at a time if she's wanted elsewhere. She leaves a room by its edge and comes in at the edge of the next one. */
export function step(actor: Actor, target: { room: RoomName; x: number }, { rooms }: Layout): Actor {
  const box = rooms[actor.room];
  const edge = box.x + box.w - MATRON_WIDTH;
  const goal = actor.room === target.room ? target.x : edge;
  const pace = actor.room === target.room ? 1 : 2;
  if (Math.abs(goal - actor.x) <= pace) {
    if (actor.room === target.room) return { ...actor, x: target.x, walking: false };
    return { room: target.room, x: rooms[target.room].x, left: false, walking: true };
  }
  const left = goal < actor.x;
  return { ...actor, x: actor.x + (left ? -pace : pace), left, walking: true };
}

/** Draws in whole pixels: a box of one colour, or a picture from scene-art.ts. */
export function brush(pen: Pen) {
  const rect = (colour: string, x: number, y: number, w: number, h: number) => {
    pen.fillStyle = colour;
    pen.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  const art = (rows: string[], x: number, y: number, flip = false, only?: string) =>
    rows.forEach((row, dy) => {
      for (const match of row.matchAll(/([^ .])\1*/g)) {
        const run = match[0].length;
        rect(only ?? PALETTE[match[1]!] ?? "#f0f", x + (flip ? row.length - match.index - run : match.index), y + dy, run, 1);
      }
    });
  return { rect, art };
}

export function drawScene(pen: Pen, layout: Layout, model: SceneModel, actor: Actor, matron: string[][], tick: number): void {
  const { rect, art } = brush(pen);
  const digits = (value: string, x: number, y: number, colour: string) => [...value].forEach((digit, index) => art(DIGITS[digit] ?? [], x + index * 4, y, false, colour));
  const glow = (colour: string, strength: number, draw: () => void) => {
    pen.globalAlpha = strength;
    pen.fillStyle = colour;
    draw();
    pen.globalAlpha = 1;
  };
  const { width, height, rooms, basement } = layout;
  pen.clearRect(0, 0, width, height);

  // Sky, stars and a moon
  for (let star = 0; star < width / 9; star++) {
    const twinkling = (star + Math.floor(tick / 12)) % 9 === 0;
    rect(twinkling ? "#6d6aa8" : "#c9c8f0", (star * 53) % width, (star * 7) % (ROOF - 7), 1, 1);
  }

  // The building: brick, with a roof that has a cat on it
  rect("#6e2f45", 0, ROOF - 4, width, height - ROOF + 4);
  for (let y = ROOF - 3; y < height; y += 3) for (let x = (y % 2) * 3; x < width; x += 7) rect("#8a3f56", x, y, 5, 1);
  rect("#e9e4f5", 0, ROOF - 5, width, 2);
  rect("#4a4470", width - 30, 3, 9, ROOF - 8);
  for (let puff = 0; puff < 3; puff++) {
    const rise = (Math.floor(tick / 4) + puff * 4) % 12;
    glow("#b9b6dd", 0.6 - rise / 24, () => pen.fillRect(width - 27 + Math.round(Math.sin(rise)), 1 - rise + 4, 3, 2));
  }
  const tail = tick % 40 < 6;
  art(CAT.map((row, y) => (tail && y === 2 ? row.replace(/m$/, " ") : row)), Math.round(width * 0.2), ROOF - 12);

  const room = (box: Box, wall: string, dado: string, floor: string) => {
    rect(wall, box.x, box.y, box.w, box.h);
    rect(dado, box.x, box.y + box.h - 26, box.w, 16);
    rect("#ffffff", box.x, box.y + box.h - 27, box.w, 1);
    rect(floor, box.x, box.y + box.h - 10, box.w, 10);
    for (let x = box.x; x < box.x + box.w; x += 12) rect("#00000018", x, box.y + box.h - 10, Math.min(6, box.x + box.w - x), 5);
    for (let x = box.x + 6; x < box.x + box.w; x += 12) rect("#00000018", x, box.y + box.h - 5, Math.min(6, box.x + box.w - x), 5);
  };

  // The ward
  const { ward, theatre, office } = rooms;
  room(ward, "#bfeadb", "#5bb89c", "#f3e6c4");
  const boxes = bedBoxes(layout, model.patients);
  boxes.forEach((box, index) => {
    const patient = model.patients[index]!;
    const x = box.x + Math.max(1, Math.floor((box.w - 54) / 2));
    const floor = ward.y + ward.h - 5;
    // A lamp over each bed
    rect("#4a4470", x + 9, ward.y, 1, 5);
    rect("#ffd23e", x + 5, ward.y + 5, 9, 2);
    glow("#fff6c2", 0.35, () => { for (let y = 0; y < 26; y++) pen.fillRect(x + 5 - Math.floor(y / 4), ward.y + 7 + y, 9 + Math.floor(y / 4) * 2, 1); });
    if (!patient.who) return curtains(x, floor);
    monitor(patient, x + 21, ward.y + 13);
    bed(patient, x, floor);
  });
  if (boxes.length === 0) mop(ward.x + ward.w / 2, ward.y + ward.h - 5);

  function curtains(x: number, floor: number) {
    rect("#4a4470", x - 1, floor - 36, 36, 1);
    for (let fold = 0; fold < 34; fold += 4) {
      rect("#e88fa8", x + fold, floor - 35, 3, 33);
      rect("#c9637f", x + fold + 3, floor - 35, 1, 33);
    }
  }

  function mop(x: number, floor: number) {
    rect("#c98b4a", x + 8, floor - 24, 1, 22);
    rect("#e9e4f5", x + 5, floor - 3, 7, 3);
    rect("#ffd23e", x - 4, floor - 8, 8, 8);
    rect("#e0a21a", x - 4, floor - 8, 8, 1);
  }

  function monitor({ who, away }: ScenePatient, x: number, y: number) {
    rect("#4a4470", x + 10, y + 14, 2, 30);
    rect("#2d2a4a", x, y, 24, 15);
    rect("#04160c", x + 1, y + 1, 22, 13);
    if (!who || away || !who.monitored) return digits("--", x + 8, y + 5, "#5b7a66");
    const colour = who.mood === "asleep" ? "#4dff7c" : who.mood === "poorly" ? "#ff5a4d" : "#ffd23e";
    if (who.total === null) return digits("?", x + 10, y + 5, colour);
    digits(String(who.total).slice(-2), x + 2, y + 2, colour);
    const calm = [0, 0, 0, -1, 3, -1, 0, 0];
    const wild = [2, -3, 1, 4, -2, 3, -4, 0];
    const wave = who.mood === "poorly" ? wild : calm;
    const at = (dot: number) => y + 10 - Math.max(-3, Math.min(3, wave[(dot + Math.floor(tick / 2)) % 8]!));
    for (let dot = 0; dot < 20; dot++) rect(colour, x + 2 + dot, Math.min(at(dot), at(dot + 1)), 1, Math.max(1, Math.abs(at(dot) - at(dot + 1))));
  }

  function head(name: string, mood: keyof typeof FACES, x: number, y: number) {
    art(Object.hasOwn(HEADS, name) ? HEADS[name]! : HEADS.parcel!, x, y);
    art(FACES[mood], x, y + 5);
  }

  function bed({ who, away }: ScenePatient, x: number, floor: number) {
    if (!who) return;
    const ill = who.mood === "poorly" && !away;
    const shiver = ill && tick % 16 < 2 ? 1 : 0;
    // Frame, mattress and pillow
    rect("#4a4470", x, floor - 22, 2, 22);
    rect("#4a4470", x + 34, floor - 14, 2, 14);
    rect("#7d77a8", x, floor - 7, 36, 2);
    rect("#ffffff", x + 2, floor - 11, 32, 4);
    rect("#e9e4f5", x + 2, floor - 14, 13, 4);
    if (away) return;
    const up = who.mood === "mended" || who.mood === "plastered" ? 4 : 0;
    head(who.name, who.mood, x + 2 + shiver, floor - 23 - up);
    if (ill) {
      rect("#ffffff", x + 11 + shiver, floor - 14, 5, 1);
      rect("#e0213c", x + 16 + shiver, floor - 14, 1, 1);
    }
    // Under a blanket, breathing
    const breath = tick % 24 < 12 ? 0 : 1;
    const blanket = ill ? "#e8804a" : "#4f7be0";
    rect(blanket, x + 13, floor - 14 - breath, 21, 9 + breath);
    rect("#ffffff", x + 13, floor - 14 - breath, 3, 9 + breath);
    rect("#00000022", x + 13, floor - 7, 21, 2);
    if (who.mood === "asleep") {
      const rise = Math.floor(tick / 5) % 9;
      art(DIGITS.z!, x + 14 + (rise % 4 < 2 ? 0 : 1), floor - 26 - rise, false, "#3b3560");
    }
    if (who.mood === "mended") {
      // It has something for you to review
      rect("#ffffff", x + 19, floor - 23, 9, 9);
      rect("#2ba84a", x + 21, floor - 21, 5, 1);
      rect("#8f8f99", x + 21, floor - 19, 5, 1);
      rect("#8f8f99", x + 21, floor - 17, 3, 1);
    }
  }

  // Theatre
  const busy = model.onTable !== null;
  const restoring = model.light === "RESTORING";
  const closed = model.light === "OUT OF SERVICE";
  if (busy || restoring) room(theatre, restoring ? "#ffe2a6" : "#a9dcf5", restoring ? "#e0a21a" : "#3f8fc9", "#dfe8f2");
  else room(theatre, "#4a5a8a", "#34406b", "#7f88ad");
  const middle = theatre.x + Math.floor(theatre.w / 2) - 4;
  const table = theatre.y + theatre.h - 5;
  rect("#d8d5ee", middle, theatre.y, 2, 6);
  rect("#d8d5ee", middle - 8, theatre.y + 6, 18, 3);
  rect(busy ? "#ffffff" : "#6d78a5", middle - 6, theatre.y + 9, 14, 1);
  if (busy) glow("#ffffff", 0.4, () => { for (let y = 0; y < 26; y++) pen.fillRect(middle - 6 - Math.floor(y / 3), theatre.y + 10 + y, 14 + Math.floor(y / 3) * 2, 1); });
  rect("#2d2a4a", middle - 1, table - 10, 4, 10);
  rect("#2d2a4a", middle - 6, table - 1, 14, 1);
  rect("#e9e4f5", middle - 17, table - 13, 36, 3);
  if (model.onTable?.who) {
    head(model.onTable.who.name, restoring ? "plastered" : "waiting", middle - 17, table - 24);
    rect("#3aa88a", middle - 5, table - 17, 24, 4);
  }
  // The light over the door
  const lamp = closed ? "#ff9d3b" : restoring ? "#ffd23e" : busy ? "#ff3b4e" : "#3b7a55";
  rect("#15122b", theatre.x + 3, theatre.y + 3, 13, 7);
  rect(lamp, theatre.x + 4, theatre.y + 4, 11, 5);
  if (restoring) {
    // Winding the clock back
    for (let arrow = 0; arrow < 2; arrow++) {
      const x = theatre.x + 6 + arrow * 4;
      rect("#15122b", x, theatre.y + 6, 1, 1);
      rect("#15122b", x + 1, theatre.y + 5, 1, 3);
    }
    for (let x = 0; x < theatre.w; x += 9) rect("#ffffff66", theatre.x + ((x - tick * 2) % theatre.w + theatre.w) % theatre.w, theatre.y + 16 + (x % 5) * 4, Math.min(6, 3 + (x % 4)), 1);
  }
  clock(theatre.x + theatre.w - 13, theatre.y + 4, restoring ? -tick * 3 : Math.floor(tick / 10));
  if (closed) for (let x = 0; x < theatre.w; x++) rect(x % 8 < 4 ? "#ffd23e" : "#15122b", theatre.x + x, theatre.y + 24 + Math.floor((x * 18) / theatre.w), 1, 4);
  if (!busy && !closed) mop(theatre.x + 12, table);

  function clock(x: number, y: number, hand: number) {
    rect("#15122b", x + 1, y, 7, 9);
    rect("#15122b", x, y + 1, 9, 7);
    rect("#ffffff", x + 1, y + 1, 7, 7);
    const [dx, dy] = [[0, -2], [2, -2], [2, 0], [2, 2], [0, 2], [-2, 2], [-2, 0], [-2, -2]][((hand % 8) + 8) % 8]!;
    rect("#15122b", x + 4, y + 4, 1, 1);
    rect("#e0213c", x + 4 + dx!, y + 4 + dy!, 1, 1);
    rect("#15122b", x + 4 + Math.sign(dx!), y + 4 + Math.sign(dy!), 1, 1);
  }

  // The office
  room(office, "#f7cfa0", "#c97f5a", "#e9d3ac");
  const ground = office.y + office.h - 5;
  // The drug cupboard, and its padlock
  rect("#ffffff", office.x + 4, office.y + 6, 19, 18);
  rect("#cfd6e6", office.x + 5, office.y + 7, 17, 16);
  rect("#e0213c", office.x + 12, office.y + 9, 3, 9);
  rect("#e0213c", office.x + 9, office.y + 12, 9, 3);
  rect("#e0a21a", office.x + 18, office.y + 17, 5, 5);
  rect("#8f8f99", office.x + 19, office.y + 15, 3, 2);
  // A window with the moon in it
  const view = office.x + office.w - 22;
  if (office.w > 62) {
    rect("#ffffff", view, office.y + 6, 18, 18);
    rect("#1d1a45", view + 1, office.y + 7, 16, 16);
    rect("#fff6c2", view + 9, office.y + 9, 5, 5);
    rect("#1d1a45", view + 11, office.y + 9, 3, 3);
    rect("#ffffff", view + 8, office.y + 6, 1, 18);
    rect("#ffffff", view, office.y + 14, 18, 1);
  }
  // A desk, a kettle that's nearly there, and the bleep
  const desk = office.x + office.w - 34;
  rect("#7a4a1e", desk, ground - 14, 32, 3);
  rect("#5a3212", desk + 2, ground - 11, 2, 11);
  rect("#5a3212", desk + 28, ground - 11, 2, 11);
  rect("#cfd6e6", desk + 3, ground - 21, 7, 7);
  rect("#8f8f99", desk + 10, ground - 20, 2, 2);
  rect("#15122b", desk + 4, ground - 22, 5, 1);
  for (let wisp = 0; wisp < 2; wisp++) glow("#ffffff", 0.7, () => pen.fillRect(desk + 11 + ((Math.floor(tick / 3) + wisp) % 2), ground - 23 - ((Math.floor(tick / 2) + wisp * 3) % 7), 2, 1));
  rect("#15122b", desk + 20, ground - 17, 9, 3);
  rect("#e0213c", desk + 22, ground - 19, 5, 2);

  // The basement
  rect("#2a2145", basement.x, basement.y, basement.w, basement.h);
  rect("#4a4470", basement.x, basement.y + 3, basement.w, 2);
  rect("#1c1633", basement.x, basement.y + basement.h - 3, basement.w, 3);
  const cellar = basement.y + basement.h - 3;
  // One shelf of saved theatres
  for (let rack = 0; rack < 3; rack++) {
    const x = basement.x + 8 + rack * 13;
    rect("#0f0c22", x, cellar - 13, 11, 13);
    for (let row = 0; row < 3; row++) {
      rect("#3b3560", x + 1, cellar - 12 + row * 4, 9, 3);
      rect((Math.floor(tick / 5) + rack * 3 + row * 5) % 7 < 4 ? "#4dff7c" : "#1b6b3a", x + 2, cellar - 11 + row * 4, 1, 1);
      rect("#ffd23e", x + 4, cellar - 11 + row * 4, 1, 1);
    }
  }
  art(INSPECTOR, basement.x + Math.round(basement.w * 0.62), cellar - INSPECTOR.length);
  glow("#ffffff", 0.35, () => { for (let web = 0; web < 6; web++) pen.fillRect(basement.x + basement.w - 1 - web, basement.y + 5 + web, 1, 6 - web); });
  // Now and then
  const scurry = (tick % 260) * 2;
  if (scurry < basement.w - 8) art(RAT, basement.x + scurry, cellar - 4);

  // Matron, in front of everything
  const pose = actor.walking && tick % 6 < 3 ? matron[1]! : matron[0]!;
  const home = rooms[actor.room];
  art(pose, actor.x, home.y + home.h - 2 - pose.length, actor.left);
}
