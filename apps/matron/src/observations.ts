import { type CiObservation, DAY_MS, HOUR_MS, type Observations } from "@matron/shared";
import type { GitHub, WorkflowRun } from "./github.ts";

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
export async function takeObservations(github: GitHub, patient: ObservedRepo, now: number): Promise<Observations> {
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
