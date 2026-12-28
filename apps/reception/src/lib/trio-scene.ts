// Draws one patient being copied into three theatres. Like the hospital, it only acts out what Matron reported.
import type { Letter, Trio } from "@matron/shared";
import { BIG, CROSS, FACES, HEADS, SURGEONS, TICK } from "./scene-art.ts";
import type { Mood } from "./scene-model.ts";
import { type Pen, brush } from "./scene.ts";

const WALL = 3;
const CORRIDOR = 40;
const ROOM = 60;
/** How many ticks a trolley takes to reach its theatre. */
export const WHEEL_TICKS = 24;
export const trioHeight = WALL * 3 + CORRIDOR + ROOM;

export interface TrioScene {
  name: string;
  rooms: { letter: Letter; look: "dark" | "arriving" | "ready" | "treating" | "better" | "worse" | "no-change" | "failed"; gone: boolean; chosen: boolean }[];
}

export function trioScene(name: string, trio: Trio | null): TrioScene {
  const rooms = trio?.rooms ?? (["A", "B", "C"] as const).map((letter) => ({ letter, step: "waiting" as const, verdict: null, discarded: false }));
  return {
    name,
    rooms: rooms.map(({ letter, step, verdict, discarded }) => ({
      letter,
      look: step === "waiting" ? "dark" : step === "copying" ? "arriving" : step === "judged" ? verdict! : step,
      gone: discarded,
      chosen: trio?.chosen === letter,
    })),
  };
}

const WALLS: Record<TrioScene["rooms"][number]["look"], [wall: string, dado: string, lamp: string]> = {
  dark: ["#4a5a8a", "#34406b", "#3b7a55"],
  arriving: ["#a9dcf5", "#3f8fc9", "#ffd23e"],
  ready: ["#a9dcf5", "#3f8fc9", "#ffd23e"],
  treating: ["#c9ecff", "#3f8fc9", "#ff3b4e"],
  better: ["#bff0c8", "#2ba84a", "#4dff7c"],
  worse: ["#f7bcbc", "#b8323f", "#ff3b4e"],
  "no-change": ["#f3e6a4", "#b8942a", "#ffd23e"],
  failed: ["#8f8f99", "#5d5790", "#ff9d3b"],
};
const MOODS: Partial<Record<TrioScene["rooms"][number]["look"], Mood>> = { better: "mended", worse: "poorly", "no-change": "waiting" };

/** `wheeled` is how many ticks it is since the trolleys set off. */
export function drawTrio(pen: Pen, width: number, { name, rooms }: TrioScene, matron: string[], wheeled: number, tick: number): void {
  const { rect, art } = brush(pen);
  const inner = width - WALL * 4;
  const each = Math.floor(inner / 3);
  pen.clearRect(0, 0, width, trioHeight);
  rect("#8a3f56", 0, 0, width, trioHeight);

  const patient = (x: number, floor: number, mood: Mood, blanket: string) => {
    rect("#4a4470", x, floor - 8, 32, 2);
    rect("#4a4470", x + 3, floor - 6, 1, 4);
    rect("#4a4470", x + 28, floor - 6, 1, 4);
    rect("#15122b", x + 2, floor - 2, 3, 2);
    rect("#15122b", x + 27, floor - 2, 3, 2);
    rect("#ffffff", x, floor - 11, 32, 3);
    art(HEADS[name] ?? HEADS.parcel!, x, floor - 22);
    art(FACES[mood], x, floor - 17);
    rect(blanket, x + 13, floor - 14, 19, 6);
    rect("#ffffff", x + 13, floor - 14, 3, 6);
  };

  // The corridor, where the original stays
  rect("#f7e7c8", WALL, WALL, width - WALL * 2, CORRIDOR);
  rect("#d9a066", WALL, WALL + CORRIDOR - 16, width - WALL * 2, 8);
  rect("#cfd6e6", WALL, WALL + CORRIDOR - 6, width - WALL * 2, 6);
  const ground = WALL + CORRIDOR - 1;
  const home = Math.round(width / 2) - 24;
  patient(home, ground, "poorly", "#e8804a");
  art(matron, home + 38, ground - matron.length);

  const top = WALL * 2 + CORRIDOR;
  const floor = top + ROOM - 4;
  rooms.forEach(({ letter, look, gone, chosen }, index) => {
    const x = WALL + index * (each + WALL);
    const [wall, dado, lamp] = WALLS[look];
    rect(wall, x, top, each, ROOM);
    rect(dado, x, top + ROOM - 26, each, 16);
    rect("#ffffff", x, top + ROOM - 27, each, 1);
    rect("#dfe8f2", x, top + ROOM - 10, each, 10);
    rect("#15122b", x + 3, top + 3, 11, 11);
    art(BIG[letter]!, x + 6, top + 6, false, "#ffffff");
    rect("#15122b", x + each - 13, top + 3, 10, 6);
    rect(lamp, x + each - 12, top + 4, 8, 4);
    const table = x + Math.floor((each - 32) / 2);
    const working = look === "treating";
    if (look !== "dark" && look !== "arriving" && !gone) {
      rect("#15122b", table + 12, top, 2, 6);
      rect("#ffffff", table + 7, top + 6, 12, 2);
    }
    if (working || look === "ready" || MOODS[look]) {
      const lean = working && tick % 6 < 3 ? 1 : 0;
      if (!gone) art(SURGEONS[letter]!, table + 19 + lean, floor - 27);
    }
    if (!gone && look !== "dark" && look !== "failed" && (look !== "arriving" || wheeled >= WHEEL_TICKS)) {
      patient(table, floor, MOODS[look] ?? "waiting", "#3aa88a");
      if (working) for (let spark = 0; spark < 3; spark++) rect("#ffd23e", table + 16 + ((tick * 5 + spark * 7) % 14), floor - 17 - ((tick + spark * 3) % 6), 1, 1);
    }
    if (look === "better") art(TICK, x + each - 12, top + 13);
    if (look === "worse") art(CROSS, x + each - 12, top + 13);
    // The shutter comes down once the copy has been destroyed
    if (gone) {
      const shutter = chosen ? 8 : ROOM - 26;
      for (let slat = 0; slat < shutter; slat += 4) {
        rect("#8f8f99", x, top + 24 + slat, each, 3);
        rect("#5d5790", x, top + 27 + slat, each, 1);
      }
      if (chosen) {
        // What's kept is the piece of paper
        rect("#ffffff", x + Math.floor(each / 2) - 7, floor - 18, 14, 16);
        for (let line = 0; line < 4; line++) rect(line === 0 ? "#2ba84a" : "#8f8f99", x + Math.floor(each / 2) - 5, floor - 15 + line * 3, line === 3 ? 6 : 10, 1);
      }
    }
  });

  // Trolleys on their way: along the corridor, then down through the ceiling, as nobody could agree on where to put the doors
  if (wheeled < WHEEL_TICKS) {
    rooms.forEach(({ look }, index) => {
      if (look !== "arriving" && look !== "ready") return;
      const to = WALL + index * (each + WALL) + Math.floor((each - 32) / 2);
      const along = Math.min(1, wheeled / (WHEEL_TICKS * 0.6));
      const down = Math.max(0, (wheeled - WHEEL_TICKS * 0.6) / (WHEEL_TICKS * 0.4));
      patient(Math.round(home + (to - home) * along), Math.round(ground + (floor - ground) * down), "waiting", "#3aa88a");
    });
  }
}
