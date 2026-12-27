// REWS: the Repository Early Warning Score (spec section 5).

export interface CiObservation {
  /** Conclusion of the latest completed run on the default branch. */
  latest: "passed" | "failed";
  /** Failed default-branch runs in the last 7 days. */
  failedRuns7d: number;
  /** The last few results, oldest first, for the ECG. Not scored. */
  history: ("passed" | "failed")[];
}

/** Raw values for one patient. `overdue` means GitHub couldn't be asked. */
export interface Observations {
  ci: CiObservation | "not-monitored" | "overdue";
  /** Age in hours of the oldest open issue labelled `critical`. Null if there are none. */
  oldestCriticalIssueHours: number | null | "overdue";
  /** Age in days of the oldest open Dependabot or Renovate pull request. */
  oldestDependencyPrDays: number | null | "overdue";
  /** Days since the last activity on the most neglected other open pull request. */
  stalestPrDays: number | null | "overdue";
  /** Days since the last commit on the default branch. */
  daysSinceCommit: number | "overdue";
}

export type Finding =
  | "main-build-failing"
  | "critical-issue"
  | "repeated-failures"
  | "overdue-dependencies"
  | "stale-pull-request"
  | "no-signs-of-life";

export type WardStatus = "stable" | "unwell" | "deteriorating" | "critical";

export type Rews =
  | {
      complete: true;
      total: number;
      red: boolean;
      status: WardStatus;
      findings: Finding[];
      /** False when the repo has no CI. Never the same thing as a passing build. */
      monitored: boolean;
    }
  | {
      /** "Obs overdue": there is no score, and never a zero in its place. */
      complete: false;
      missing: (keyof Observations)[];
    };

export type CompleteRews = Extract<Rews, { complete: true }>;

export const POINTS: Record<Finding, number> = {
  "main-build-failing": 3,
  "critical-issue": 3,
  "repeated-failures": 2,
  "overdue-dependencies": 1,
  "stale-pull-request": 1,
  "no-signs-of-life": 1,
};

export const RED_POINTS = 3;

export function scoreRews(obs: Observations, options: { dormant?: boolean } = {}): Rews {
  const { ci, oldestCriticalIssueHours, oldestDependencyPrDays, stalestPrDays, daysSinceCommit } = obs;
  if (
    ci === "overdue" ||
    oldestCriticalIssueHours === "overdue" ||
    oldestDependencyPrDays === "overdue" ||
    stalestPrDays === "overdue" ||
    daysSinceCommit === "overdue"
  ) {
    const keys = Object.keys(obs) as (keyof Observations)[];
    return { complete: false, missing: keys.filter((key) => obs[key] === "overdue") };
  }

  const findings: Finding[] = [];
  if (ci !== "not-monitored" && ci.latest === "failed") findings.push("main-build-failing");
  if (oldestCriticalIssueHours !== null && oldestCriticalIssueHours > 24) findings.push("critical-issue");
  if (ci !== "not-monitored" && ci.failedRuns7d >= 3) findings.push("repeated-failures");
  if (oldestDependencyPrDays !== null && oldestDependencyPrDays > 14) findings.push("overdue-dependencies");
  if (stalestPrDays !== null && stalestPrDays >= 14) findings.push("stale-pull-request");
  if (!options.dormant && daysSinceCommit >= 30) findings.push("no-signs-of-life");

  const total = findings.reduce((sum, finding) => sum + POINTS[finding], 0);
  const red = findings.some((finding) => POINTS[finding] >= RED_POINTS);
  return { complete: true, total, red, status: statusFor(total, red), findings, monitored: ci !== "not-monitored" };
}

export function statusFor(total: number, red: boolean): WardStatus {
  if (total >= 6) return "critical";
  if (total >= 4 || red) return "deteriorating";
  if (total >= 2) return "unwell";
  return "stable";
}

export type Trend = "rising" | "falling" | "steady";

/** Compares with the last complete score. Null when there is nothing to compare. */
export function trend(current: number, previous: number | null): Trend | null {
  if (previous === null) return null;
  if (current > previous) return "rising";
  return current < previous ? "falling" : "steady";
}
