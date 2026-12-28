// The walk-in clinic. The visitor's own browser asks GitHub, so Matron's token and Sprites aren't involved.
import { type Finding, type Observations, type Rews, type WorkflowRun, scoreRews, takeObservations } from "@matron/shared";

const PAGE = 100;

/** Accepts `owner/repo`, or any link to a repo on GitHub. */
export function readRepoName(typed: string): string | null {
  const name = typed.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "").replace(/[?#].*$/, "");
  const [owner = "", repo = ""] = name.split("/");
  const bare = repo.replace(/\.git$/, "");
  if (!/^[a-z\d](-?[a-z\d]){0,38}$/i.test(owner) || !/^[\w.-]{1,100}$/.test(bare) || /^\.+$/.test(bare)) return null;
  return `${owner}/${bare}`;
}

export type CheckUp =
  | { kind: "seen"; repo: string; url: string; rews: Rews; obs: Observations; workflow: string | null; tooManyPulls: boolean }
  | { kind: "archived"; repo: string }
  | { kind: "not-found" | "busy" | "unreachable" };

class Refused extends Error {
  readonly kind: "not-found" | "busy" | "unreachable";
  constructor(kind: Refused["kind"]) {
    super(kind);
    this.kind = kind;
  }
}

/** The parts of GitHub's replies that are read here. */
type Json = any;

/** Seven reads at most. GitHub gives each address 60 an hour without an account. */
export async function examine(repo: string, now: number, fetcher: typeof fetch = fetch): Promise<CheckUp> {
  // Matron shows a missing answer as "obs overdue". A visitor who has hit the limit deserves to know that's why.
  let busy = false;
  const get = async (path: string): Promise<Json> => {
    let response: Response;
    try {
      // This header is one that a browser may send without asking GitHub first.
      response = await fetcher(`https://api.github.com/repos/${path}`, {
        headers: { accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new Refused("unreachable");
    }
    if (response.status === 403 || response.status === 429) {
      busy = true;
      throw new Refused("busy");
    }
    if (response.status === 404) throw new Refused("not-found");
    if (!response.ok) throw new Refused("unreachable");
    try {
      return await response.json();
    } catch {
      throw new Refused("unreachable");
    }
  };

  try {
    const patient = await get(repo);
    // GitHub follows a renamed repo, so its answer has the name to use.
    const name: string = patient.full_name;
    if (patient.archived) return { kind: "archived", repo: name };
    const branch: string = patient.default_branch;

    const runs: WorkflowRun[] | null = await get(`${name}/actions/runs?branch=${encodeURIComponent(branch)}&status=completed&per_page=${PAGE}`).then(
      ({ workflow_runs }: Json) =>
        workflow_runs
          .map((run: Json) => ({ path: String(run.path).split("@")[0]!, event: run.event, conclusion: run.conclusion, createdAt: Date.parse(run.created_at) }))
          .sort((a: WorkflowRun, b: WorkflowRun) => b.createdAt - a.createdAt),
      () => null,
    );
    const workflow = runs && mainWorkflow(runs);
    let tooManyPulls = false;

    const obs = await takeObservations(
      {
        completedRuns: async () => runs ?? Promise.reject(new Refused("unreachable")),
        // The oldest come first, and only the oldest counts.
        openIssues: async () =>
          (await get(`${name}/issues?state=open&labels=critical&sort=created&direction=asc&per_page=${PAGE}`))
            .filter((issue: Json) => !issue.pull_request)
            .map((issue: Json) => ({
              labels: issue.labels.map((label: Json) => (typeof label === "string" ? label : label.name)),
              createdAt: Date.parse(issue.created_at),
            })),
        // The oldest and the most neglected, because a busy repo has far more than one page.
        pulls: async () => {
          const pages: Json[][] = await Promise.all(
            ["created", "updated"].map((sort) => get(`${name}/pulls?state=open&sort=${sort}&direction=asc&per_page=${PAGE}`)),
          );
          tooManyPulls = pages[0]!.length === PAGE;
          const unique = new Map(pages.flat().map((pull) => [pull.number, pull]));
          return [...unique.values()].map((pull) => ({
            author: pull.user?.login ?? "",
            createdAt: Date.parse(pull.created_at),
            updatedAt: Date.parse(pull.updated_at),
          }));
        },
        headCommit: async () => {
          const [commit] = await get(`${name}/commits?sha=${encodeURIComponent(branch)}&per_page=1`);
          return { committedAt: Date.parse(commit.commit.committer.date) };
        },
      },
      { repo: name, defaultBranch: branch, ciWorkflow: workflow ?? "" },
      now,
    );
    if (busy) return { kind: "busy" };
    return { kind: "seen", repo: name, url: `https://github.com/${name}`, rews: scoreRews(obs), obs, workflow, tooManyPulls };
  } catch (error) {
    return { kind: error instanceof Refused ? error.kind : "unreachable" };
  }
}

/** Nobody has told her which workflow matters, so she takes the busiest one that sounds like a test or a build. */
export function mainWorkflow(runs: WorkflowRun[]): string | null {
  const counts = new Map<string, number>();
  for (const { path, event } of runs) {
    if (event === "push" && path.startsWith(".github/")) counts.set(path, (counts.get(path) ?? 0) + 1);
  }
  const busiest = [...counts].sort((a, b) => b[1] - a[1]).map(([path]) => path);
  const sounds = (path: string) => /(^|[^a-z])(ci|tests?|testing|build|checks?|node|main)([^a-z]|$)/i.test(path.split("/").at(-1)!.replace(/\.ya?ml$/, ""));
  return busiest.find(sounds) ?? busiest[0] ?? null;
}

const SAID: Record<Finding, string> = {
  "main-build-failing": "The main build is failing, and it's been left like that where anybody could trip over it.",
  "critical-issue": "Somebody wrote \"critical\" on an issue, and then everybody went home.",
  "repeated-failures": "Three failed builds in a week isn't bad luck. It's a lifestyle.",
  "overdue-dependencies": "There's a dependency update in the waiting room that has started knitting.",
  "stale-pull-request": "Someone sent you a pull request in good faith. They have aged.",
  "no-signs-of-life": "No commits for a month. I held a mirror to it.",
};

/** What she says out loud: the worst thing she found, and never something she didn't measure. */
export function opinion(rews: Rews): string {
  if (!rews.complete) return "I can't give you a score, because GitHub didn't tell me everything. I won't make one up. Try again in a bit.";
  const [worst] = rews.findings;
  if (worst) return SAID[worst];
  if (!rews.monitored) return "Nothing obvious, but there are no builds to look at. It says it feels fine. They all say that.";
  return "Nothing wrong with it. I looked twice, out of spite. Go home.";
}
