import type { ForkingHost } from "@matron/shared";
import type { TheatreClient } from "@matron/theatre";
import type { BoardFeed } from "./board-feed.ts";
import type { GitHub } from "./github.ts";
import type { Memory, Patient } from "./memory.ts";
import type { Planner } from "./planning.ts";

/** A patient, with what's needed to look after it. */
export interface WardPatient extends Patient {
  defaultBranch: string;
  ciWorkflow: string;
}

export interface Limits {
  operationsPerRound: number;
  tokensPerRound: number;
  /** One run of the test suite. */
  testMs: number;
  /** From admission to the last treatment. Reversal isn't held to it. */
  admissionMs: number;
  /** How long theatre may take to come back after a restore. */
  restoreMs: number;
  /** How far into a round a new operation may still start. */
  lastStartMs: number;
}

const MINUTE = 60_000;

export const DEFAULT_LIMITS: Limits = {
  operationsPerRound: 2,
  tokensPerRound: 200_000,
  testMs: 5 * MINUTE,
  admissionMs: 15 * MINUTE,
  restoreMs: 3 * MINUTE,
  lastStartMs: 40 * MINUTE,
};

/** Everything Matron works with. Local mode and the real ward differ only in what's plugged in here. */
export interface Ward {
  memory: Memory;
  github: GitHub;
  planner: Planner;
  theatre: TheatreClient;
  /** Opens copies of theatre, for a patient that one treatment didn't help. Null keeps her to one theatre. */
  copier: ForkingHost | null;
  limits: Limits;
  board: BoardFeed;
  now: () => number;
  log: (line: string) => void;
}
