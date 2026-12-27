// The verdict is code, not opinion (spec section 6).
import type { SuiteRun } from "./results.ts";

export interface Baseline {
  /** Failed in both baseline runs. These are what treatment must fix. */
  targets: string[];
  /** Passed in both. None of these may be lost. */
  passing: string[];
  /** The two runs disagreed. Left out of every comparison and named in the handover. */
  flaky: string[];
}

export type Verdict = "better" | "worse" | "no-change";

export interface Comparison {
  verdict: Verdict;
  /** Passed before, doesn't pass now. */
  broken: string[];
  /** Target tests that pass now. */
  fixed: string[];
  /** Target tests that still don't. */
  remaining: string[];
}

export function readBaseline(first: SuiteRun, second: SuiteRun): Baseline {
  const a = statuses(first);
  const b = statuses(second);
  const baseline: Baseline = { targets: [], passing: [], flaky: [] };
  for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    if (a.get(id) !== b.get(id)) baseline.flaky.push(id);
    else if (a.get(id) === "failed") baseline.targets.push(id);
    else if (a.get(id) === "passed") baseline.passing.push(id);
    // Skipped or to-do in both runs: neither passing nor failing, so not compared.
  }
  return baseline;
}

export function judge(baseline: Baseline, after: SuiteRun): Comparison {
  const now = after.ran ? statuses(after) : new Map<string, string>();
  // Only an actual pass counts. Missing, skipped and to-do all fall through as "not passing".
  const passes = (id: string) => now.get(id) === "passed";
  const broken = baseline.passing.filter((id) => !passes(id));
  const fixed = baseline.targets.filter(passes);
  const remaining = baseline.targets.filter((id) => !passes(id));

  let verdict: Verdict = "no-change";
  if (!after.ran || broken.length > 0) verdict = "worse";
  else if (fixed.length > 0 && remaining.length === 0 && exitExplained(baseline, after)) verdict = "better";
  return { verdict, broken, fixed, remaining };
}

/** A suite that passes every test yet still exits with an error hasn't recovered, unless a flaky test did it. */
function exitExplained(baseline: Baseline, after: SuiteRun): boolean {
  if (after.exitCode === 0) return true;
  const failed = after.tests.filter((test) => test.status === "failed");
  return failed.length > 0 && failed.every((test) => baseline.flaky.includes(test.id));
}

/** After a restore, the results must be the baseline again, flaky tests aside. */
export function matchesBaseline(baseline: Baseline, run: SuiteRun): boolean {
  if (!run.ran) return false;
  const again = readBaseline(run, run);
  const settled = (ids: string[]) => ids.filter((id) => !baseline.flaky.includes(id)).join("\n");
  return settled(again.targets) === baseline.targets.join("\n") && settled(again.passing) === baseline.passing.join("\n");
}

function statuses(run: SuiteRun): Map<string, string> {
  const map = new Map<string, string>();
  for (const { id, status } of run.tests) {
    // Two tests can share an ID. Any that doesn't pass speaks for both.
    if (!map.has(id) || status !== "passed") map.set(id, status);
  }
  return map;
}
