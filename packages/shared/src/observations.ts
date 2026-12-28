import { DAY_MS, HOUR_MS } from "./clock.ts";
import type { CiObservation, Observations } from "./rews.ts";

export interface WorkflowRun {
  path: string;
  event: string;
  conclusion: string | null;
  createdAt: number;
}

/** Whoever reads GitHub: Matron on her round, or a visitor's browser at the walk-in clinic. */
export interface ObservationSource {
  /** Newest first. */
  completedRuns(repo: string, branch: string): Promise<WorkflowRun[]>;
  openIssues(repo: string): Promise<{ labels: string[]; createdAt: number }[]>;
  pulls(repo: string, state: "open"): Promise<{ author: string; createdAt: number; updatedAt: number }[]>;
  headCommit(repo: string, branch: string): Promise<{ committedAt: number }>;
}

export interface ObservedRepo {
  repo: string;
  defaultBranch: string;
  ciWorkflow: string;
}

const DEPENDENCY_BOTS = ["dependabot[bot]", "renovate[bot]"];
const FAILED = ["failure", "timed_out", "startup_failure"];
/** How many builds the ECG shows. */
const HISTORY = 12;
const IGNORED = ["cancelled", "skipped"];

/** Takes a full set. Anything GitHub won't answer is "overdue", and never quietly fine. */
export async function takeObservations(github: ObservationSource, patient: ObservedRepo, now: number): Promise<Observations> {
  const { repo, defaultBranch } = patient;
  const overdue = (): "overdue" => "overdue";
  const [runs, issues, pulls, commit] = await Promise.all([
    github.completedRuns(repo, defaultBranch).catch(overdue),
    github.openIssues(repo).catch(overdue),
    github.pulls(repo, "open").catch(overdue),
    github.headCommit(repo, defaultBranch).catch(overdue),
  ]);

  const oldest = (times: number[], unit: number) => (times.length === 0 ? null : (now - Math.min(...times)) / unit);
  const isBot = (author: string) => DEPENDENCY_BOTS.includes(author.toLowerCase());
  return {
    ci: runs === "overdue" ? runs : readCi(runs, patient.ciWorkflow, now),
    oldestCriticalIssueHours:
      issues === "overdue"
        ? issues
        : oldest(
            issues.filter((issue) => issue.labels.some((label) => label.toLowerCase() === "critical")).map((issue) => issue.createdAt),
            HOUR_MS,
          ),
    oldestDependencyPrDays:
      pulls === "overdue" ? pulls : oldest(pulls.filter((pull) => isBot(pull.author)).map((pull) => pull.createdAt), DAY_MS),
    stalestPrDays:
      pulls === "overdue" ? pulls : oldest(pulls.filter((pull) => !isBot(pull.author)).map((pull) => pull.updatedAt), DAY_MS),
    daysSinceCommit: commit === "overdue" ? commit : (now - commit.committedAt) / DAY_MS,
  };
}

function readCi(runs: WorkflowRun[], workflow: string, now: number): CiObservation | "not-monitored" {
  const counted = runs.filter(
    (run) => run.path === workflow && !run.event.startsWith("pull_request") && run.conclusion !== null && !IGNORED.includes(run.conclusion),
  );
  const failed = (run: WorkflowRun) => FAILED.includes(run.conclusion!);
  if (counted.length === 0) return "not-monitored";
  return {
    latest: failed(counted[0]!) ? "failed" : "passed",
    failedRuns7d: counted.filter((run) => failed(run) && now - run.createdAt <= 7 * DAY_MS).length,
    history: counted.slice(0, HISTORY).reverse().map((run) => (failed(run) ? "failed" : "passed")),
  };
}
