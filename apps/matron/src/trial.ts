// A trial: the same operation many times over, each with a fresh memory, to see how often the main claim holds.
// Claude, theatre, the tests and the reversal are whatever the ward uses. GitHub is a stand-in, so nothing is opened.
import { randomUUID } from "node:crypto";
import { type RepoFile, judge, readBaseline } from "@matron/shared";
import type { TheatreClient } from "@matron/theatre";
import { BoardFeed } from "./board-feed.ts";
import { GitHub } from "./github.ts";
import { FakeGitHub, behindGateway } from "./local/fake-github.ts";
import { type Outcome, type ReversalEvidence, Memory } from "./memory.ts";
import { operate } from "./operation.ts";
import type { Planner } from "./planning.ts";
import type { ForkingHost } from "@matron/shared";
import { emptyTheatre } from "./put-back.ts";
import type { Limits, Ward } from "./ward.ts";

const HOLDER = "trial-";
const HEARTBEAT_MS = 30_000;
const GATEWAY = "https://gateway.stand-in";

export interface TrialCase {
  repo: string;
  source: RepoFile[];
}

export interface TrialRun {
  run: number;
  repo: string;
  outcome: Outcome;
  reason: string;
  tookMs: number;
  tokens: number;
  /** One for each thing Claude suggested, applied or not. */
  treatments: { diagnosis: string; patch: string | null; verdict: string | null; broken: string[]; /** Failing tests that it left failing. */ remaining: number | null; note: string | null }[];
  /** A treatment broke something that worked before. */
  harmed: boolean;
  /** Theatre was put back after every treatment that didn't work, and all four checks passed. */
  proved: boolean;
  evidence: ReversalEvidence | null;
}

export interface TrialOptions {
  /** The ward's own memory. Only its lock and theatre's state are used. */
  memory: Memory;
  theatre: TheatreClient;
  copier?: ForkingHost | null;
  planner: Planner;
  limits: Limits;
  /** One operation each, in this order. */
  cases: TrialCase[];
  /** Starts no more operations once this many Claude tokens have gone. */
  maxTokens?: number | undefined;
  log: (line: string) => void;
  now?: () => number;
}

/** Runs the trial. It stops early only if theatre can't be shown to be clean, or the tokens run out. */
export async function runTrial({ memory, theatre, copier = null, planner, limits, cases, maxTokens = Infinity, log, now = Date.now }: TrialOptions): Promise<TrialRun[]> {
  const fault = memory.theatreFault(theatre.host.name);
  if (fault) throw new Error(`Theatre is out of service: ${fault}`);
  const holder = HOLDER + randomUUID();
  // The same lock as rounds and drills, because there's one theatre.
  if (!memory.takeLock(holder, now())) throw new Error("Theatre is busy with a round or a drill");
  let lost = false;
  const heartbeat = setInterval(() => (lost ||= !memory.heartbeat(holder, now())), HEARTBEAT_MS);
  const runs: TrialRun[] = [];
  try {
    for (const [index, patient] of cases.entries()) {
      if (lost) throw new Error("A round has taken over");
      if (runs.reduce((sum, { tokens }) => sum + tokens, 0) >= maxTokens) {
        log(`Stopped after ${index} of ${cases.length}, because the token allowance is used up`);
        break;
      }
      const run = index + 1;
      const result = await once(run, patient);
      runs.push(result.run);
      log(`${run}/${cases.length} ${patient.repo} ${describeRun(result.run)}`);
      if (result.fault) {
        memory.closeTheatre(theatre.host.name, result.fault);
        break;
      }
    }
    return runs;
  } finally {
    if (!lost && !memory.theatreFault(theatre.host.name)) {
      await emptyTheatre(theatre, limits).catch((error) =>
        memory.closeTheatre(theatre.host.name, `Theatre couldn't be cleaned after a trial: ${(error as Error).message}`),
      );
    }
    clearInterval(heartbeat);
    memory.releaseLock(holder);
  }

  async function once(run: number, { repo, source }: TrialCase): Promise<{ run: TrialRun; fault: string | null }> {
    const startedAt = now();
    const roundId = `trial-${run}`;
    // Nothing is carried from one run to the next, or she'd learn the answer.
    const fresh = new Memory(":memory:");
    try {
      const fake = new FakeGitHub(now);
      fake.addRepo(repo, source, []);
      const github = new GitHub({ baseUrl: GATEWAY, fetch: behindGateway([repo], fake.fetch) });
      const ward: Ward = { memory: fresh, github, planner, theatre, copier, limits, board: new BoardFeed(), now, log: () => {} };
      const patient = { ...fresh.savePatient({ repo, bed: 1, status: "active", public: true }), defaultBranch: "main", ciWorkflow: "" };
      fresh.openRound(roundId, startedAt);
      const commit = await github.headCommit(repo, "main");
      const { id, outcome, reason, evidence } = await operate(ward, patient, roundId, { commit, source: await github.readSource(repo, commit) });
      const treatments = fresh.treatments(id).map(({ diagnosis, patch, verdict, broken, note, before, after }) => ({
        diagnosis, patch, verdict, broken, note, remaining: before && after ? judge(readBaseline(before, before), after).remaining.length : null,
      }));
      return {
        fault: fresh.theatreFault(theatre.host.name),
        run: {
          run,
          repo,
          outcome: outcome!,
          reason: reason ?? "",
          tookMs: now() - startedAt,
          tokens: fresh.round(roundId)!.tokensUsed,
          treatments,
          harmed: treatments.some(({ verdict }) => verdict === "worse"),
          // An operation only ends as REVERSED if every reversal in it passed. Any other way, it's abandoned.
          proved: Boolean(outcome === "REVERSED" && evidence?.restarted && evidence.markerGone && evidence.sourceMatches && evidence.testsMatch),
          evidence,
        },
      };
    } finally {
      fresh.close();
    }
  }
}

function describeRun({ outcome, harmed, proved, treatments, tookMs, tokens }: TrialRun): string {
  const verdicts = treatments.map(({ verdict, note }) => verdict ?? note ?? "nothing").join(", then ");
  return `${outcome}. Harm: ${harmed ? "yes" : "no"}. Reversal proved: ${proved ? "yes" : "no"}. (${verdicts}; ${Math.round(tookMs / 1000)} s, ${tokens} tokens)`;
}

export function summarise(runs: TrialRun[]): string {
  const harmed = runs.filter((run) => run.harmed);
  const outcomes = new Map<string, number>();
  for (const { outcome } of runs) outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
  return [
    `${runs.length} operations: ${[...outcomes].map(([outcome, count]) => `${count} ${outcome}`).join(", ")}`,
    `Harm done in ${harmed.length}. Reversed and proved in ${harmed.filter((run) => run.proved).length} of those ${harmed.length}.`,
  ].join("\n");
}

/**
 * The same treatments, under three rules for what gets sent to the owner:
 * the first patch with no check at all, the first that fixes the failing tests, and Matron's own rule.
 */
export function compareRules(runs: TrialRun[]): { rule: string; sent: number; fixed: number; harmful: number }[] {
  const rules: [string, (treatment: TrialRun["treatments"][number]) => boolean][] = [
    ["Send the first patch", () => true],
    ["Send the first that fixes the failing tests", ({ remaining }) => remaining === 0],
    ["Matron: every test, before and after", ({ verdict }) => verdict === "better"],
  ];
  return rules.map(([rule, sends]) => {
    const sent = runs.flatMap(({ treatments }) => treatments.filter(({ verdict }) => verdict !== null).find(sends) ?? []);
    return {
      rule,
      sent: sent.length,
      fixed: sent.filter(({ verdict }) => verdict === "better").length,
      harmful: sent.filter(({ verdict }) => verdict === "worse").length,
    };
  });
}
