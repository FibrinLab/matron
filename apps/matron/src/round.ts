// The night round (spec section 4).
import { randomUUID } from "node:crypto";
import { DAY_MS, dateIn, scoreRews, trend } from "@matron/shared";
import { type Bleep, type BleepReason, bleep, branchPrefix } from "./correspondence.ts";
import { type Pull, UnsuitableSource } from "./github.ts";
import { type HandoverFacts, type PatientFacts, type Voice, writeHandover } from "./handover.ts";
import { type Referral, cleanTheatre, closeInterrupted, operate } from "./operation.ts";
import { takeObservations } from "./observations.ts";
import { gatewayRefusesMerge } from "./safety-check.ts";
import type { Ward, WardPatient } from "./ward.ts";

const HEARTBEAT_MS = 30_000;

export interface RoundOptions {
  timezone: string;
  /** Start another round on a date that already has one. */
  fresh?: boolean;
  voice: Voice | null;
  /** How the safety check reaches the gateway. It doesn't go through the GitHub client. */
  gateway: { baseUrl: string; fetch?: typeof fetch };
}

export type RoundResult =
  | { status: "finished"; roundId: string; handover: string }
  | { status: "already-done"; roundId: string; handover: string }
  | { status: "busy" }
  | { status: "stopped"; roundId: string; reason: string };

export async function runRound(ward: Ward, patients: WardPatient[], options: RoundOptions): Promise<RoundResult> {
  const { memory } = ward;
  const holder = randomUUID();
  if (!memory.takeLock(holder, ward.now())) return { status: "busy" };
  let lockLost = false;
  const heartbeat = setInterval(() => (lockLost ||= !memory.heartbeat(holder, ward.now())), HEARTBEAT_MS);
  try {
    const date = dateIn(options.timezone, new Date(ward.now()));
    const roundId = options.fresh ? memory.freshRoundId(date) : date;
    if (memory.round(roundId)?.status === "finished") {
      return { status: "already-done", roundId, handover: memory.handover(roundId)?.text ?? "" };
    }
    const newNight = memory.round(roundId) === null;
    memory.openRound(roundId, ward.now());
    ward.log(`Round ${roundId}`);
    await ward.board.changed();
    // A theatre closed on an earlier night gets one chance to prove itself. One closed tonight stays closed.
    const { name } = ward.theatre.host;
    if (newNight && memory.theatreFault(name) && (await cleanTheatre(ward))) memory.reopenTheatre(name);
    return await walkTheWard(ward, patients.filter(({ status }) => status !== "discharged"), roundId, options, () => lockLost);
  } finally {
    clearInterval(heartbeat);
    memory.releaseLock(holder);
  }
}

async function walkTheWard(
  ward: Ward,
  patients: WardPatient[],
  roundId: string,
  options: RoundOptions,
  lockLost: () => boolean,
): Promise<RoundResult> {
  const { memory, limits } = ward;
  const startedAt = ward.now();

  for (const patient of patients) {
    const check = await gatewayRefusesMerge(patient.repo, options.gateway);
    if (check.refused) continue;
    const reason = `The merge safety check failed for ${patient.repo}: ${check.detail}`;
    ward.log(reason);
    await bleep(ward, patient, roundId, "safety-check", null, "The merge safety check failed, so I stopped the round", [
      `Before each round I ask to merge a pull request that doesn't exist, and the connector gateway should refuse. This time, ${check.detail}.`,
      "Check the connector's path rules. I won't treat anyone until this passes.",
    ]);
    memory.closeRound(roundId, "stopped", ward.now());
    await ward.board.changed();
    return { status: "stopped", roundId, reason };
  }

  await closeInterrupted(ward, patients);

  // Observations. A resumed round keeps the ones it already has.
  for (const patient of patients) {
    if (memory.observation(roundId, patient.id)) continue;
    const raw = await takeObservations(ward.github, patient, ward.now());
    const rews = scoreRews(raw, { dormant: patient.status === "dormant" });
    memory.saveObservation(roundId, patient.id, ward.now(), raw, rews);
    ward.log(`Bed ${patient.bed}: ${rews.complete ? `REWS ${rews.total}, ${rews.status}` : `obs overdue (${rews.missing.join(", ")})`}`);
    await ward.board.changed();
  }

  // Who needs treating, and who gets a bleep instead
  const bleeps = new Map<number, Bleep>();
  const notTreated = new Map<number, string>();
  const send = async (patient: WardPatient, reason: BleepReason, title: string, paragraphs: string[]) => {
    const sent = await bleep(ward, patient, roundId, reason, null, title, paragraphs);
    if (sent) bleeps.set(patient.id, sent);
  };
  const list: { patient: WardPatient; total: number; lastSeen: number }[] = [];
  for (const patient of patients) {
    const { rews } = memory.observation(roundId, patient.id)!;
    if (!rews.complete) {
      notTreated.set(patient.id, "I don't treat a patient I can't observe.");
      continue;
    }
    if (rews.status === "critical") {
      await send(patient, "critical", `This repo is critical, with a REWS of ${rews.total}`, [
        "It scored 6 or more on tonight's round, so I'm telling you now and not waiting for the handover.",
        rews.findings.map((finding) => `- ${finding.replaceAll("-", " ")}`).join("\n"),
      ]);
    }
    if (rews.status !== "deteriorating" && rews.status !== "critical") continue;
    if (!rews.findings.includes("main-build-failing")) {
      notTreated.set(patient.id, "There's no failing build, so I couldn't tell whether a treatment had worked.");
      if (rews.findings.includes("critical-issue")) {
        await send(patient, "critical-issue", "A critical issue has been open for over a day", [
          "The build is passing, so I have no way to check a fix. This needs a person.",
        ]);
      }
      continue;
    }
    if (patient.status !== "active") {
      notTreated.set(patient.id, "This repo is marked dormant.");
      continue;
    }
    list.push({ patient, total: rews.total, lastSeen: memory.pastAdmissions(patient.id)[0]?.admittedAt ?? 0 });
  }

  // Sickest first, and ties go to whoever has waited longest.
  list.sort((a, b) => b.total - a.total || a.lastSeen - b.lastSeen || a.patient.bed - b.patient.bed);
  let operations = patients.filter((patient) => memory.admission(roundId, patient.id)).length;
  for (const { patient } of list) {
    if (memory.admission(roundId, patient.id)) continue;
    const fault = memory.theatreFault(ward.theatre.host.name);
    if (lockLost()) throw new Error("Another round has taken over");
    if (fault) notTreated.set(patient.id, "Theatre is out of service.");
    else if (operations >= limits.operationsPerRound) notTreated.set(patient.id, "Tonight's operating list was full.");
    else if (ward.now() - startedAt > limits.lastStartMs) notTreated.set(patient.id, "It was too late in the round to start.");
    else {
      const assessed = await assess(ward, patient);
      if ("referral" in assessed) {
        operations++;
        await operate(ward, patient, roundId, assessed.referral);
      } else {
        notTreated.set(patient.id, assessed.unfit);
        if (assessed.tellOwner) {
          await send(patient, "ineligible", "I can't treat this repo", [`The main build is failing, but ${assessed.unfit}`]);
        }
      }
    }
  }
  if (operations > 0 && !memory.theatreFault(ward.theatre.host.name)) await cleanTheatre(ward);

  const facts: HandoverFacts = {
    roundId,
    patients: await Promise.all(patients.map((patient) => gatherFacts(ward, patient, roundId, bleeps, notTreated))),
    theatreFault: memory.theatreFault(ward.theatre.host.name),
  };
  const { text, entries, tokens } = await writeHandover(facts, options.voice);
  memory.addTokens(roundId, tokens);
  memory.saveHandover(roundId, facts, entries, text);
  memory.closeRound(roundId, "finished", ward.now());
  await ward.board.changed();
  return { status: "finished", roundId, handover: text };
}

/** Decides whether a failing patient can be operated on (spec section 6). */
async function assess(ward: Ward, patient: WardPatient): Promise<{ referral: Referral } | { unfit: string; tellOwner: boolean }> {
  try {
    const commit = await ward.github.headCommit(patient.repo, patient.defaultBranch);
    // Nothing has changed since Matron's last pull request, and it's still waiting. There's no point operating again.
    const last = ward.memory.pastAdmissions(patient.id).find((past) => past.outcome === "RECOVERED");
    if (last && last.commit === commit.sha) {
      const open = await ward.github.pulls(patient.repo, "open");
      const waiting = open.find((pull) => pull.branch.startsWith(branchPrefix(last.signature!)));
      if (waiting) return { unfit: `My pull request is still waiting for you: ${waiting.url}`, tellOwner: false };
    }
    const source = await ward.github.readSource(patient.repo, commit);
    const unfit = unfitForTheatre(source);
    return unfit ? { unfit, tellOwner: true } : { referral: { commit, source } };
  } catch (error) {
    if (error instanceof UnsuitableSource) return { unfit: `${error.message}.`, tellOwner: true };
    return { unfit: "GitHub wouldn't give me the source.", tellOwner: false };
  }
}

function unfitForTheatre(source: Referral["source"]): string | null {
  const read = (path: string) => source.find((file) => file.path === path)?.content;
  if (read("package-lock.json") === undefined) return "there's no package-lock.json.";
  let script: unknown;
  try {
    script = JSON.parse(read("package.json") ?? "")?.scripts?.test;
  } catch {
    return "there's no readable package.json.";
  }
  return typeof script === "string" && /\bnode\b[^&|;]*\s--test\b/.test(script) ? null : "its test script doesn't use node --test.";
}

async function gatherFacts(
  ward: Ward,
  patient: WardPatient,
  roundId: string,
  bleeps: Map<number, Bleep>,
  notTreated: Map<number, string>,
): Promise<PatientFacts> {
  const { memory } = ward;
  const { rews } = memory.observation(roundId, patient.id)!;
  const last = memory.lastCompleteScore(patient.id, roundId);
  const admission = memory.admission(roundId, patient.id);
  const treatments = admission ? memory.treatments(admission.id) : [];
  const evidence = admission?.evidence;
  const before = admission && memory.readmissionOf(admission);
  return {
    bed: patient.bed,
    repo: patient.repo,
    status: rews.complete ? rews.status : "obs overdue",
    total: rews.complete ? rews.total : null,
    trend: rews.complete ? trend(rews.total, last?.total ?? null) : null,
    findings: rews.complete ? rews.findings : [],
    monitored: rews.complete ? rews.monitored : true,
    lastKnown: last && { total: last.total, ageMs: ward.now() - last.takenAt },
    operation: admission && {
      outcome: admission.outcome!,
      reason: admission.reason ?? "",
      link: admission.link,
      diagnosis: treatments.findLast((treatment) => treatment.diagnosis !== "")?.diagnosis ?? null,
      flaky: admission.baseline?.flaky ?? [],
      attempts: treatments.length,
      readmittedAfterMs: before ? admission.admittedAt - before.admittedAt : null,
      madeItWorse: treatments.some(({ verdict }) => verdict === "worse"),
      provedReversal: Boolean(evidence?.restarted && evidence.markerGone && evidence.sourceMatches && evidence.testsMatch),
    },
    notTreated: notTreated.get(patient.id) ?? null,
    bleep: bleeps.get(patient.id) ?? null,
    lastPull: await lastPull(ward, patient, roundId),
  };
}

/** What you did with the last pull request from an earlier round. */
async function lastPull(ward: Ward, patient: WardPatient, roundId: string): Promise<PatientFacts["lastPull"]> {
  const past = ward.memory.pastAdmissions(patient.id).find((each) => each.outcome === "RECOVERED" && each.roundId !== roundId);
  if (!past?.link) return null;
  const pulls = await ward.github.pulls(patient.repo, "all").catch((): Pull[] => []);
  const pull = pulls.find((each) => each.url === past.link);
  if (!pull) return null;
  return {
    url: pull.url,
    state: pull.merged ? "merged" : pull.state,
    ageDays: Math.floor((ward.now() - pull.createdAt) / DAY_MS),
  };
}
