// The pull requests and bleeps Matron writes, and how she avoids writing them twice (spec section 9).
import { DAY_MS, type Patch, type SuiteRun, countTests } from "@matron/shared";
import type { Commit, Pull } from "./github.ts";
import { BLEEP_OPENING, PULL_OPENING, pick } from "./lines.ts";
import type { Admission } from "./memory.ts";
import type { Ward, WardPatient } from "./ward.ts";

export type BleepReason =
  | "abandoned"
  | "critical"
  | "critical-issue"
  | "ineligible"
  | "needs-a-person"
  | "not-reproduced"
  | "safety-check";

export interface Bleep {
  url: string;
  /** Null if this is new. Otherwise how long the same bleep has been sitting there. */
  ignoredForDays: number | null;
}

const HOUSE_NOTE = "_Written by Matron, an automated agent. She can't merge anything. A person needs to check this. That's you._";

/** Text from repos and from Claude. It mustn't notify anyone, or pose as one of Matron's hidden markers. */
export const defuse = (text: string): string => text.replace(/@(?=\w)/g, "@\u200b").replaceAll("<!--", "<\u200b!--");

/** A code block that its own content can't close. */
function codeBlock(text: string, language = ""): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${defuse(text).trimEnd()}\n${fence}`;
}

export const branchPrefix = (signature: string): string => `matron/${signature}-`;

export async function openMatronPull(ward: Ward, patient: WardPatient, signature: string): Promise<Pull | null> {
  const pulls = await ward.github.pulls(patient.repo, "open");
  return pulls.find((pull) => pull.branch.startsWith(branchPrefix(signature))) ?? null;
}

export interface PullContents {
  admission: Admission;
  base: Commit;
  patch: Patch;
  title: string;
  summary: string;
  diagnosis: string;
  before: SuiteRun;
  after: SuiteRun;
  attempt: number;
  readmittedFrom: Admission | null;
}

export async function openRecoveryPull(ward: Ward, patient: WardPatient, contents: PullContents): Promise<string> {
  const { admission, base, patch } = contents;
  const signature = admission.signature!;
  const key = `pull:${admission.id}`;
  const intent = ward.memory.intend(key, "pull-request", ward.now());
  const existing = intent.url ?? (await openMatronPull(ward, patient, signature))?.url;
  if (existing) {
    ward.memory.complete(key, existing);
    return existing;
  }

  const title = defuse(contents.title.replace(/\s+/g, " ").trim()).slice(0, 100) || "Fix the failing build";
  let branch = "";
  for (let number = 1; ; number++) {
    if (number > 50) throw new Error("There are too many old Matron branches for this problem");
    branch = `${branchPrefix(signature)}${number}`;
    if (await ward.github.createBranch(patient.repo, branch, base, patch.files, title)) break;
  }
  const url = await ward.github.openPull(patient.repo, { title, body: pullBody(contents), head: branch, base: patient.defaultBranch });
  ward.memory.complete(key, url);
  return url;
}

function pullBody({ admission, base, before, after, attempt, diagnosis, summary, readmittedFrom }: PullContents): string {
  const count = (run: SuiteRun) => {
    const { passed, total } = countTests(run);
    return `${passed} of ${total} passing`;
  };
  return [
    pick(PULL_OPENING, admission.signature!),
    defuse(summary),
    `**Diagnosis (Claude's opinion):** ${defuse(diagnosis)}`,
    [
      "| | |",
      "|---|---|",
      `| Tests before | ${count(before)} |`,
      `| Tests after | ${count(after)} |`,
      `| Commit treated | \`${base.sha}\` |`,
      `| Attempts | ${attempt} |`,
      `| Seen before | ${readmittedFrom ? `Yes, on ${day(readmittedFrom.admittedAt)}` : "Not in the last 30 days"} |`,
    ].join("\n"),
    `Admission \`${admission.id}\`, failure signature \`${admission.signature}\`.`,
    HOUSE_NOTE,
  ].join("\n\n");
}

/**
 * Opens an issue, unless the same bleep is still open. Never throws: a failed
 * bleep is reported in the handover, and mustn't stop the round.
 */
export async function bleep(
  ward: Ward,
  patient: WardPatient,
  roundId: string,
  reason: BleepReason,
  signature: string | null,
  title: string,
  paragraphs: string[],
): Promise<Bleep | null> {
  const marker = `<!-- matron-bleep ${patient.repo} ${reason} ${signature ?? "none"} -->`;
  const key = `bleep:${roundId}:${patient.repo}:${reason}:${signature ?? "none"}`;
  try {
    const intent = ward.memory.intend(key, "bleep", ward.now());
    if (intent.url) return { url: intent.url, ignoredForDays: null };

    const existing = (await ward.github.openIssues(patient.repo)).find((issue) => issue.body.includes(marker));
    if (existing) {
      ward.memory.complete(key, existing.url);
      return { url: existing.url, ignoredForDays: Math.floor((ward.now() - existing.createdAt) / DAY_MS) };
    }
    const body = [pick(BLEEP_OPENING[reason], key), ...paragraphs, HOUSE_NOTE, marker].join("\n\n");
    const url = await ward.github.openIssue(patient.repo, { title: defuse(title), body });
    ward.memory.complete(key, url);
    ward.log(`Bed ${patient.bed}: bleeped the owner, ${url}`);
    return { url, ignoredForDays: null };
  } catch (error) {
    ward.log(`Bed ${patient.bed}: the bleep didn't go through. ${(error as Error).message}`);
    return null;
  }
}

export const quoteLog = (text: string): string => codeBlock(text);
export const quoteDiff = (diff: string): string => codeBlock(diff, "diff");
const day = (at: number) => new Date(at).toISOString().slice(0, 10);
