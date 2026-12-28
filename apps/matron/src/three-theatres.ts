// Three copies of one patient, treated at the same time and judged against the same baseline (spec section 6).
import { randomUUID } from "node:crypto";
import {
  type Baseline,
  type ForkingHost,
  type Letter,
  type Patch,
  type SuiteRun,
  type Trio,
  type TrioRoom,
  countTests,
  judge,
  matchesBaseline,
} from "@matron/shared";
import { TheatreClient } from "@matron/theatre";
import type { Memory } from "./memory.ts";

export interface Case {
  letter: Letter;
  patch: Patch;
}

export interface Outcome {
  rooms: TrioRoom[];
  runs: Map<Letter, SuiteRun>;
  /** The safest treatment that worked, or null if none did. */
  chosen: Letter | null;
  /** The original has the source it started with, and nothing was ever given to it. */
  untouched: boolean;
}

interface Options {
  memory: Memory;
  /** The original. It must hold the patient, with a `baseline` checkpoint, and it's never treated. */
  theatre: TheatreClient;
  host: ForkingHost;
  baseline: Baseline;
  sourceHash: string | null;
  cases: Case[];
  limits: { testMs: number; restoreMs: number };
  pollMs: number;
  now: () => number;
  changed?: (step: Trio["step"], rooms: TrioRoom[]) => void;
}

export const emptyRoom = (letter: Letter): TrioRoom => ({
  letter, step: "waiting", identical: null, startedAt: null, finishedAt: null, after: null, verdict: null, fixed: [], broken: [], changedLines: 0, discarded: false,
});

export async function treatInParallel(options: Options): Promise<Outcome> {
  const { memory, theatre, host, baseline, sourceHash, cases, limits, pollMs, now, changed = () => {} } = options;
  const original = await theatre.health();
  const rooms = cases.map(({ letter, patch }) => ({ ...emptyRoom(letter), step: "copying" as TrioRoom["step"], changedLines: patch.changedLines }));
  const runs = new Map<Letter, SuiteRun>();
  const names = cases.map(({ letter }) => `${host.name}-${letter.toLowerCase()}-${randomUUID().slice(0, 8)}`);
  let step: Trio["step"] = "copying";
  const show = (room?: TrioRoom, change: Partial<TrioRoom> = {}) => {
    if (room) Object.assign(room, change);
    changed(step, rooms);
  };
  const failed = (room: TrioRoom, error: unknown) => {
    console.error(`Theatre ${room.letter}: ${(error as Error).message}`);
    show(room, { step: "failed" });
    return null;
  };
  show();
  let chosen: Letter | null = null;
  try {
    const open = await Promise.all(
      names.map(async (name, index) => {
        const room = rooms[index]!;
        try {
          memory.addCopy(name);
          const copy = new TheatreClient(await host.fork("baseline", name), pollMs);
          const health = await copy.waitUntilOpen(limits.restoreMs);
          const [run] = await copy.run({ kind: "verify", testTimeoutMs: limits.testMs }, limits.testMs + 30_000);
          const identical =
            sourceHash !== null && health.sourceHash === sourceHash && !health.contaminated && health.processId !== original.processId && matchesBaseline(baseline, run!);
          show(room, { identical });
          if (!identical) throw new Error("the copy isn't the same as the original");
          show(room, { step: "ready" });
          return copy;
        } catch (error) {
          return failed(room, error);
        }
      }),
    );

    // Nobody starts until every theatre that's going to open has opened.
    step = "treating";
    await Promise.all(
      open.map(async (copy, index) => {
        if (!copy) return;
        const room = rooms[index]!;
        const { letter, patch } = cases[index]!;
        try {
          show(room, { step: "treating", startedAt: now() });
          const [after] = await copy.run({ kind: "treat", files: patch.files, testTimeoutMs: limits.testMs }, limits.testMs + 30_000);
          runs.set(letter, after!);
          const { verdict, fixed, broken } = judge(baseline, after!);
          // Tests that vanished still count, so the total never shrinks to hide them.
          const { passed, total } = countTests(after!);
          const expected = [...baseline.passing, ...baseline.targets].filter(isTest).length;
          show(room, { step: "judged", finishedAt: now(), verdict, fixed: fixed.filter(isTest), broken: broken.filter(isTest), after: { passed, total: Math.max(total, expected) } });
        } catch (error) {
          failed(room, error);
        }
      }),
    );
    chosen = safest(rooms, cases);
  } finally {
    // The winner goes too. Its patch is kept, and nothing else about it is needed.
    step = "discarding";
    await Promise.all(
      names.map(async (name, index) => {
        try {
          await discard(memory, host, name);
          show(rooms[index], { discarded: true });
        } catch (error) {
          // It stays on the list, and goes before the next three are opened.
          console.error(`${name} couldn't be discarded: ${(error as Error).message}`);
        }
      }),
    );
  }
  const still = await theatre.health();
  const untouched = !still.contaminated && sourceHash !== null && still.sourceHash === sourceHash && still.processId === original.processId;
  return { rooms, runs, chosen, untouched };
}

/** It has to have fixed everything and broken nothing. After that, whoever changed least. */
export function safest(rooms: TrioRoom[], cases: Case[]): Letter | null {
  const files = (letter: Letter) => cases.find((each) => each.letter === letter)!.patch.files.length;
  return (
    rooms
      .filter(({ verdict }) => verdict === "better")
      .toSorted((a, b) => a.changedLines - b.changedLines || files(a.letter) - files(b.letter) || a.letter.localeCompare(b.letter))[0]?.letter ?? null
  );
}

async function discard(memory: Memory, host: ForkingHost, name: string): Promise<void> {
  await host.discard(name);
  memory.forgetCopy(name);
}

/** Gets rid of any copies that a crash or a failure left behind. */
export async function clearCopies(memory: Memory, host: ForkingHost): Promise<void> {
  for (const name of memory.copies()) await discard(memory, host, name);
}

const isTest = (id: string) => id.includes(" > ");
