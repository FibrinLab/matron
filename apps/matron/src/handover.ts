// The morning handover. Code writes every fact, and Claude adds one remark (spec section 12).
import { DAY_MS, type Finding, HOUR_MS, type Trend, type WardStatus } from "@matron/shared";
import { AFTER_OPERATION, COMPLAINTS, NOT_MONITORED, NOT_PROVED, OBS_OVERDUE, STABLE, WATCHING, pick } from "./lines.ts";
import type { Outcome } from "./memory.ts";

export interface PatientFacts {
  bed: number;
  repo: string;
  status: WardStatus | "obs overdue" | "discharged";
  /** Tonight's score, or null if it couldn't be worked out. */
  total: number | null;
  trend: Trend | null;
  findings: Finding[];
  monitored: boolean;
  lastKnown: { total: number; ageMs: number } | null;
  /** Set if there was an operation tonight. */
  operation: {
    outcome: Outcome;
    reason: string;
    link: string | null;
    diagnosis: string | null;
    flaky: string[];
    attempts: number;
    readmittedAfterMs: number | null;
    /** False if a treatment was undone only because it did nothing. */
    madeItWorse: boolean;
    provedReversal: boolean;
  } | null;
  /** Why there wasn't one, if one was needed. */
  notTreated: string | null;
  bleep: { url: string; ignoredForDays: number | null } | null;
  /** What became of the last pull request Matron opened. */
  lastPull: { url: string; state: "merged" | "closed" | "open"; ageDays: number } | null;
}

export interface HandoverFacts {
  roundId: string;
  patients: PatientFacts[];
  theatreFault: string | null;
}

/** One dry line per patient. It never carries a fact. */
export interface Voice {
  remark(facts: PatientFacts): Promise<{ text: string; tokens: number }>;
}

const FINDINGS: Record<Finding, string> = {
  "main-build-failing": "main build failing",
  "critical-issue": "a critical issue open for over a day",
  "repeated-failures": "repeated failures this week",
  "overdue-dependencies": "dependency updates overdue",
  "stale-pull-request": "a pull request going stale",
  "no-signs-of-life": "no signs of life for a month",
};

/** One patient's part of the handover, kept apart so the board can leave out private patients. */
export interface HandoverEntry {
  bed: number;
  lines: { heading: string; text: string }[];
  remark: string;
}

type Remarkable = Pick<PatientFacts, "status" | "monitored" | "findings"> & {
  operation: Pick<NonNullable<PatientFacts["operation"]>, "outcome" | "provedReversal"> | null;
};

/** What Matron says without Claude. `seed` chooses between lines that are equally true. */
export function stockRemark({ operation, status, monitored, findings }: Remarkable, seed: string): string {
  if (operation) {
    const { outcome, provedReversal } = operation;
    return pick(outcome === "REVERSED" && !provedReversal ? NOT_PROVED : AFTER_OPERATION[outcome], seed);
  }
  if (status === "obs overdue") return pick(OBS_OVERDUE, seed);
  if (!monitored) return pick(NOT_MONITORED, seed);
  if (status === "stable" && findings.length === 0) return pick(STABLE, seed);
  return pick(COMPLAINTS.find(([finding]) => findings.includes(finding))?.[1] ?? WATCHING, seed);
}

/** One line per bed per round. */
export const remarkSeed = (roundId: string, bed: number): string => `${roundId}/${bed}`;

/** A remark can't carry anything that might pass for a fact, or notify anyone. */
export const isSafeRemark = (text: string): boolean =>
  text.trim() !== "" && text.length <= 200 && !/[\d@<>\n]|https?:|www\.|\w\.(com|dev|io|org|net)\b/i.test(text);

export async function writeHandover(facts: HandoverFacts, voice: Voice | null): Promise<{ text: string; entries: HandoverEntry[]; tokens: number }> {
  let tokens = 0;
  const entries: HandoverEntry[] = [];
  const lines = [`# Handover, ${facts.roundId}`];
  if (facts.theatreFault) lines.push(`**Theatre is out of service.** ${oneLine(facts.theatreFault)}`);
  const quiet: string[] = [];

  for (const patient of facts.patients) {
    if (patient.status === "discharged") continue;
    if (patient.status === "stable" && patient.monitored && !patient.operation && !patient.bleep) {
      quiet.push(`Bed ${patient.bed}, ${patient.repo}: stable, REWS ${patient.total}.`);
      continue;
    }
    const rows = sbar(patient);
    let remark = stockRemark(patient, remarkSeed(facts.roundId, patient.bed));
    if (voice) {
      const said = await voice.remark(patient).catch(() => null);
      tokens += said?.tokens ?? 0;
      if (said && isSafeRemark(said.text)) remark = said.text.trim();
    }
    lines.push(`## Bed ${patient.bed}: ${patient.repo}`, rows.map(({ heading, text }) => `- **${heading}:** ${text}`).join("\n"), `> ${remark}`);
    entries.push({ bed: patient.bed, lines: rows, remark });
  }
  if (quiet.length > 0) lines.push("## Nothing to report", quiet.map((line) => `- ${line}`).join("\n"));
  return { text: `${lines.join("\n\n")}\n`, entries, tokens };
}

function sbar(patient: PatientFacts): HandoverEntry["lines"] {
  const { operation } = patient;
  const rows: [string, string[]][] = [
    ["Situation", [situation(patient)]],
    ["Background", background(patient)],
    ["Assessment", assessment(patient)],
    ["Recommendation", [recommendation(patient)]],
  ];
  if (operation?.flaky.length) rows[2]![1].push(`Flaky tests, left out: ${operation.flaky.map(oneLine).join(", ")}.`);
  return rows
    .filter(([, sentences]) => sentences.length > 0)
    .map(([heading, sentences]) => ({ heading, text: sentences.join(" ") }));
}

function situation({ status, total, trend, findings, monitored, lastKnown }: PatientFacts): string {
  if (status === "obs overdue") {
    return lastKnown ? `Obs overdue. The last known REWS was ${lastKnown.total}, ${age(lastKnown.ageMs)} ago.` : "Obs overdue, and there is no earlier score.";
  }
  const parts = [`${status[0]!.toUpperCase()}${status.slice(1)}, REWS ${total}${trend ? ` and ${trend}` : ""}`];
  if (findings.length > 0) parts.push(findings.map((finding) => FINDINGS[finding]).join(", "));
  return `${parts.join(": ")}.${monitored ? "" : " Not monitored: there is no CI."}`;
}

function background({ operation, lastPull }: PatientFacts): string[] {
  const lines: string[] = [];
  if (operation?.readmittedAfterMs != null) lines.push(`Readmitted with the same complaint after ${age(operation.readmittedAfterMs)}.`);
  if (lastPull?.state === "merged") lines.push("You merged my last pull request. I noticed. Well done.");
  if (lastPull?.state === "closed") lines.push("You closed my last pull request without merging it. I noticed that too.");
  if (lastPull?.state === "open" && lastPull.ageDays >= 1) {
    lines.push(`I left you a pull request ${count(lastPull.ageDays, "day")} ago. It has gone cold: ${lastPull.url}`);
  }
  return lines;
}

function assessment({ operation, notTreated }: PatientFacts): string[] {
  if (!operation) return notTreated ? [`Not treated. ${notTreated}`] : [];
  const lines = [`${operation.reason}`];
  if (operation.diagnosis) lines.push(`Claude's opinion: ${oneLine(operation.diagnosis)}`);
  if (operation.provedReversal) lines.push("Theatre was restored, and all four checks passed.");
  return lines;
}

function recommendation({ operation, bleep, status }: PatientFacts): string {
  const ignored = bleep?.ignoredForDays ? ` That bleep has been ignored for ${count(bleep.ignoredForDays, "day")}.` : "";
  if (operation?.outcome === "RECOVERED") return `Review the pull request today: ${operation.link}`;
  const link = operation?.link ?? bleep?.url;
  if (link) return `Needs you: ${link}${ignored}`;
  if (operation) return "Needs you. My bleep didn't go through.";
  return status === "obs overdue" ? "Check that GitHub can be reached." : "Keep an eye on it.";
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const count = (number: number, unit: string) => `${number} ${unit}${number === 1 ? "" : "s"}`;
const age = (ms: number) => (ms < DAY_MS ? count(Math.max(1, Math.round(ms / HOUR_MS)), "hour") : count(Math.round(ms / DAY_MS), "day"));
