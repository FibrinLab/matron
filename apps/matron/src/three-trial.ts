// Three opinions from whoever plans for the ward, tried at the same time on a demo patient. GitHub takes no part.
import { randomUUID } from "node:crypto";
import { type ForkingHost, type Letter, type RepoFile, type TrioRoom, countTests, readBaseline } from "@matron/shared";
import type { TheatreClient } from "@matron/theatre";
import { HEARTBEAT_MS } from "./drill.ts";
import type { Memory } from "./memory.ts";
import type { Planner } from "./planning.ts";
import { emptyTheatre } from "./put-back.ts";
import { askThree } from "./three-opinions.ts";
import { clearCopies, treatInParallel } from "./three-theatres.ts";
import type { Limits } from "./ward.ts";

export interface ThreeRecord {
  before: { passed: number; total: number };
  tokens: number;
  opinions: { letter: Letter; diagnosis: string | null; patch: string | null; why: string | null }[];
  rooms: TrioRoom[];
  chosen: Letter | null;
  untouched: boolean | null;
}

interface Options {
  memory: Memory;
  theatre: TheatreClient;
  host: ForkingHost;
  planner: Planner;
  limits: Limits;
  repo: string;
  source: RepoFile[];
  pollMs?: number;
}

export async function runThree({ memory, theatre, host, planner, limits, repo, source, pollMs = 250 }: Options): Promise<ThreeRecord> {
  const fault = memory.theatreFault(host.name);
  if (fault) throw new Error(`Theatre is out of service: ${fault}`);
  const holder = `three-${randomUUID()}`;
  if (!memory.takeLock(holder, Date.now())) throw new Error("Theatre is busy");
  const heartbeat = setInterval(() => memory.heartbeat(holder, Date.now()), HEARTBEAT_MS);
  try {
    await clearCopies(memory, host);
    await emptyTheatre(theatre, limits);
    await theatre.admit({ id: holder, repo, commit: "0".repeat(40), files: source });
    const [first, second] = await theatre.run({ kind: "baseline", testTimeoutMs: limits.testMs }, limits.testMs * 2 + 60_000);
    if (!first?.ran || !second?.ran) throw new Error("The test suite doesn't run in theatre");
    const baseline = readBaseline(first, second);
    await host.checkpoint("baseline");
    const { sourceHash } = await theatre.health();
    const notes = {
      repo, source, failures: first.tests.filter(({ id }) => baseline.targets.includes(id)), logTail: first.logTail, history: [], previous: null,
      passingCount: baseline.passing.filter((id) => id.includes(" > ")).length,
    };
    const opinions = await askThree(planner, notes, source, 1, new Set());
    const cases = opinions.flatMap((opinion) => opinion.case ?? []);
    const result = cases.length > 0 ? await treatInParallel({ memory, theatre, host, baseline, sourceHash, cases, limits, pollMs, now: Date.now }) : null;
    return {
      before: countTests(first),
      tokens: opinions.reduce((sum, { plan }) => sum + plan.tokens, 0),
      opinions: opinions.map(({ letter, plan, case: tried, why }) => ({ letter, diagnosis: plan.decision === "none" ? null : plan.diagnosis, patch: tried?.patch.diff ?? null, why })),
      rooms: result?.rooms ?? [],
      chosen: result?.chosen ?? null,
      untouched: result?.untouched ?? null,
    };
  } finally {
    await emptyTheatre(theatre, limits).catch((error) => memory.closeTheatre(host.name, `Theatre couldn't be cleaned after three operations: ${(error as Error).message}`));
    clearInterval(heartbeat);
    memory.releaseLock(holder);
  }
}
