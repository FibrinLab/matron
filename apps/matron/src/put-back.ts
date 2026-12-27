// Putting theatre back, and proving it (spec section 6). Rounds and drills both use this, so a drill shows the real thing.
import { type Baseline, matchesBaseline } from "@matron/shared";
import type { TheatreClient } from "@matron/theatre";
import type { ReversalEvidence } from "./memory.ts";

interface Times {
  /** How long theatre may take to come back after a restore. */
  restoreMs: number;
  /** One run of the test suite. */
  testMs: number;
}

/** Restores the empty theatre, or throws. */
export async function emptyTheatre(theatre: TheatreClient, { restoreMs }: Pick<Times, "restoreMs">): Promise<void> {
  const before = await theatre.health().catch(() => null);
  await theatre.host.restore("clean");
  const health = await theatre.waitForRestart(before?.processId ?? null, restoreMs);
  if (health.contaminated || health.admission) throw new Error("the clean checkpoint isn't clean");
}

/** Restores the `baseline` checkpoint and checks it four ways. `problem` is null only if every check passed. */
export async function putBack(
  theatre: TheatreClient,
  baseline: Baseline,
  sourceHash: string | null,
  { restoreMs, testMs }: Times,
): Promise<{ evidence: ReversalEvidence; problem: string | null; tookMs: number | null }> {
  const evidence: ReversalEvidence = { oldProcessId: "", newProcessId: null, restarted: false, markerGone: false, sourceMatches: false, testsMatch: false };
  let trouble = "";
  let tookMs: number | null = null;
  try {
    evidence.oldProcessId = (await theatre.health()).processId;
    const asked = performance.now();
    await theatre.host.restore("baseline");
    const health = await theatre.waitForRestart(evidence.oldProcessId, restoreMs);
    tookMs = Math.round(performance.now() - asked);
    evidence.newProcessId = health.processId;
    evidence.restarted = true;
    evidence.markerGone = !health.contaminated;
    evidence.sourceMatches = sourceHash !== null && health.sourceHash === sourceHash;
    if (evidence.markerGone && evidence.sourceMatches) {
      const [again] = await theatre.run({ kind: "verify", testTimeoutMs: testMs }, testMs + 30_000);
      evidence.testsMatch = matchesBaseline(baseline, again!);
    }
  } catch (error) {
    trouble = ` ${(error as Error).message}`;
  }
  const failed = [
    !evidence.restarted && "theatre didn't restart",
    !evidence.markerGone && "the contamination marker is still there",
    !evidence.sourceMatches && "the source doesn't match",
    !evidence.testsMatch && "the tests don't match the baseline",
  ].filter(Boolean);
  return { evidence, tookMs, problem: failed.length > 0 ? `The reversal couldn't be proved: ${failed.join(", ")}.${trouble}` : null };
}
