// One operation, from admission to outcome (spec section 6).
import { randomUUID } from "node:crypto";
import {
  type Baseline,
  type RepoFile,
  type SuiteRun,
  type TestResult,
  buildPatch,
  countTests,
  failureSignature,
  judge,
  readBaseline,
} from "@matron/shared";
import { bleep, defuse, openMatronPull, openRecoveryPull, quoteDiff, quoteLog } from "./correspondence.ts";
import type { Commit } from "./github.ts";
import type { Admission, Outcome, Treatment } from "./memory.ts";
import { type CaseNotes, type PreviousAttempt, writePlanRequest } from "./planning.ts";
import { emptyTheatre, putBack } from "./put-back.ts";
import { askThree, inTheatre } from "./three-opinions.ts";
import { type Case as TrialCase, clearCopies, treatInParallel } from "./three-theatres.ts";
import type { Ward, WardPatient } from "./ward.ts";

const MAX_ATTEMPTS = 2;

/** Theatre couldn't be shown to be back as it was. Nobody else goes in tonight. */
class ReversalFailed extends Error {}

/** A patient found fit for surgery. */
export interface Referral {
  commit: Commit;
  source: RepoFile[];
}

interface Case extends Referral {
  patient: WardPatient;
  roundId: string;
  id: string;
  /** Treatment stops here. Reversal doesn't. */
  deadline: number;
}

/** Operates, and always ends with a closed admission. */
export async function operate(ward: Ward, patient: WardPatient, roundId: string, referral: Referral): Promise<Admission> {
  const { memory, theatre } = ward;
  const now = ward.now();
  const id = `${roundId}-bed-${patient.bed}-${randomUUID().slice(0, 6)}`;
  memory.admit({ id, roundId, patientId: patient.id, commit: referral.commit.sha, admittedAt: now });
  ward.log(`Bed ${patient.bed}: admitted to ${theatre.host.name}`);
  await ward.board.changed();

  const operation: Case = { ...referral, patient, roundId, id, deadline: now + ward.limits.admissionMs };
  try {
    const { outcome, reason } = await perform(ward, operation);
    memory.closeAdmission(id, outcome, reason, ward.now());
  } catch (error) {
    const reason = (error as Error).message;
    ward.log(`Bed ${patient.bed}: abandoned. ${reason}`);
    if (error instanceof ReversalFailed) memory.closeTheatre(theatre.host.name, reason);
    else await cleanTheatre(ward);
    memory.closeAdmission(id, "ABANDONED", reason, ward.now());
  }

  const admission = memory.admission(roundId, patient.id)!;
  ward.log(`Bed ${patient.bed}: ${admission.outcome}`);
  if (admission.outcome !== "RECOVERED" && !admission.link) {
    const sent = await bleepOutcome(ward, patient, admission);
    if (sent) memory.setLink(id, sent.url);
  }
  await ward.board.changed();
  return memory.admission(roundId, patient.id)!;
}

/** Puts theatre back to its empty state. If that can't be done, theatre is closed. */
export async function cleanTheatre(ward: Ward): Promise<boolean> {
  const { theatre, memory, limits } = ward;
  await ward.board.restoring(true);
  try {
    await emptyTheatre(theatre, limits);
    return true;
  } catch (error) {
    memory.closeTheatre(theatre.host.name, `Theatre couldn't be cleaned: ${(error as Error).message}`);
    return false;
  } finally {
    await ward.board.restoring(false);
  }
}

async function perform(ward: Ward, operation: Case): Promise<{ outcome: Outcome; reason: string }> {
  const { memory, theatre, limits } = ward;
  const { patient, id, source, commit, deadline } = operation;

  if (!(await cleanTheatre(ward))) throw new Error(memory.theatreFault(theatre.host.name)!);
  await theatre.admit({ id, repo: patient.repo, commit: commit.sha, files: source });
  const [first, second] = await theatre.run({ kind: "baseline", testTimeoutMs: limits.testMs }, deadline - ward.now());
  if (!first?.ran || !second?.ran) throw new Error("The test suite doesn't run in theatre");

  const baseline = readBaseline(first, second);
  const failures = first.tests.filter((test) => baseline.targets.includes(test.id));
  const signature = failures.length > 0 ? failureSignature(failures) : null;
  memory.setBaseline(id, baseline, signature);
  if (!signature) {
    const flaky = baseline.flaky.length > 0 ? ` These tests are flaky: ${baseline.flaky.join(", ")}` : "";
    return { outcome: "NOT_REPRODUCED", reason: `The failure doesn't happen in theatre.${flaky}` };
  }
  ward.log(`Bed ${patient.bed}: baseline taken, ${failures.length} failing, signature ${signature}`);
  await ward.board.changed();

  const waiting = await openMatronPull(ward, patient, signature);
  if (waiting) {
    memory.setLink(id, waiting.url);
    return { outcome: "REFERRED", reason: "There is already an open pull request for this problem" };
  }

  // Everything needed to prove a reversal is taken down before anything is changed.
  await theatre.host.checkpoint("baseline");
  const { sourceHash } = await theatre.health();
  const slowestRun = Math.max(first.durationMs, second.durationMs);
  const history = memory.treatmentHistory(patient.id, signature);
  const failedHashes = new Set(history.filter((past) => past.verdict !== "better").map((past) => past.patchHash!));

  let previous: PreviousAttempt | null = null;
  let applied = 0;
  const story: string[] = [];
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (attempt > 1 && deadline - ward.now() < slowestRun * 3) {
      story.push("There wasn't time for another attempt.");
      break;
    }
    if (memory.round(operation.roundId)!.tokensUsed >= limits.tokensPerRound) {
      story.push("Tonight's Claude allowance is used up.");
      break;
    }
    const record = (treatment: Partial<Treatment>) =>
      memory.saveTreatment(id, {
        attempt, diagnosis: "", patch: null, patchHash: null, verdict: null, note: null, broken: [], before: first, after: null, ...treatment,
      });

    const notes: CaseNotes = {
      repo: patient.repo,
      source,
      failures,
      passingCount: baseline.passing.filter((test) => test.includes(" > ")).length,
      logTail: first.logTail,
      history: history.map((past) => ({ patch: past.patch!, worked: past.verdict === "better" })),
      previous,
    };
    // One treatment went in and didn't help. That's a difficult patient, so she stops guessing one at a time.
    if (applied > 0 && ward.copier) {
      const result = await threeAtOnce(ward, operation, { notes, attempt, before: first, baseline, sourceHash, failedHashes });
      if (result.url) return { outcome: "RECOVERED", reason: result.reason };
      story.push(result.reason);
      break;
    }
    const plan = await ward.planner.plan(writePlanRequest(notes, attempt));
    memory.addTokens(operation.roundId, plan.tokens);
    memory.setState(id, "DIAGNOSED");
    await ward.board.changed();

    if (plan.decision === "refer") {
      record({ diagnosis: plan.diagnosis, note: "Claude referred this to a person" });
      story.push("Claude says this needs a person.");
      break;
    }
    if (plan.decision === "none") {
      record({ note: plan.reason });
      story.push(`${plan.reason}.`);
      // What was learnt from an applied patch is worth more than this.
      previous ??= { patch: null, verdict: null, rejected: plan.reason, broken: [] };
      continue;
    }

    const built = buildPatch(source, plan, failedHashes);
    if (!built.ok) {
      const why = built.reasons.join("; ");
      record({ diagnosis: plan.diagnosis, note: `The patch was rejected: ${why}` });
      ward.log(`Bed ${patient.bed}: attempt ${attempt} rejected. ${why}`);
      story.push(`Patch ${attempt} didn't pass the safety checks.`);
      previous = { patch: null, verdict: null, rejected: why, broken: [] };
      continue;
    }
    const { patch } = built;

    // From here a crash or an error must count as "applied".
    memory.setState(id, "TREATED");
    applied++;
    ward.log(`Bed ${patient.bed}: attempt ${attempt} going in`);
    await ward.board.changed();
    let after: SuiteRun;
    try {
      const runs = await theatre.run({ kind: "treat", files: patch.files, testTimeoutMs: limits.testMs }, deadline - ward.now());
      after = runs[0]!;
    } catch (error) {
      record({ diagnosis: plan.diagnosis, patch: patch.diff, patchHash: patch.hash, note: (error as Error).message });
      throw error;
    }
    const result = judge(baseline, after);
    // Saved before anything else happens, because a restore wipes theatre's own copy.
    record({ diagnosis: plan.diagnosis, patch: patch.diff, patchHash: patch.hash, verdict: result.verdict, broken: result.broken, after });
    ward.log(`Bed ${patient.bed}: attempt ${attempt} is ${result.verdict}${result.broken.length ? `, and broke ${result.broken.join(", ")}` : ""}`);

    if (result.verdict === "better") {
      const url = await openRecoveryPull(ward, patient, {
        admission: memory.admission(operation.roundId, patient.id)!,
        base: commit,
        patch,
        title: plan.prTitle,
        summary: plan.prSummary,
        diagnosis: plan.diagnosis,
        before: first,
        after,
        attempt,
        readmittedFrom: memory.readmissionOf(memory.admission(operation.roundId, patient.id)!),
      });
      memory.setLink(id, url);
      return { outcome: "RECOVERED", reason: "Every failing test passes, and nothing else broke." };
    }

    await reverse(ward, operation, baseline, sourceHash);
    failedHashes.add(patch.hash);
    story.push(result.verdict === "worse" ? "Treatment made it worse, and was undone." : "Treatment didn't work, and was undone.");
    const broken = result.broken.map(
      (testId): TestResult => after.tests.find((test) => test.id === testId) ?? { id: testId, status: "failed" },
    );
    previous = { patch: patch.diff, verdict: result.verdict, rejected: null, broken };
  }

  return { outcome: applied > 0 ? "REVERSED" : "REFERRED", reason: story.join(" ") };
}

interface Difficult {
  notes: CaseNotes;
  attempt: number;
  before: SuiteRun;
  baseline: Baseline;
  sourceHash: string | null;
  failedHashes: ReadonlySet<string>;
}

/** Three opinions, tried at the same time on three copies. The original is never touched, so there's nothing to reverse. */
async function threeAtOnce(ward: Ward, operation: Case, difficult: Difficult): Promise<{ url: string | null; reason: string }> {
  const { memory, theatre, limits } = ward;
  const { patient, id, source, commit, roundId } = operation;
  const { notes, attempt, before, baseline, sourceHash, failedHashes } = difficult;
  const host = ward.copier!;

  ward.log(`Bed ${patient.bed}: a difficult one. Asking for three opinions`);
  const opinions = await askThree(ward.planner, notes, source, attempt, failedHashes);
  memory.addTokens(roundId, opinions.reduce((sum, { plan }) => sum + plan.tokens, 0));
  const cases = opinions.flatMap((opinion): TrialCase[] => (opinion.case ? [opinion.case] : []));
  let result: Awaited<ReturnType<typeof treatInParallel>> | null = null;
  let trouble = "";
  if (cases.length > 0) {
    ward.log(`Bed ${patient.bed}: opening ${cases.length} theatres at once`);
    try {
      await clearCopies(memory, host);
      result = await treatInParallel({ memory, theatre, host, baseline, sourceHash, cases, limits, pollMs: 1000, now: ward.now });
    } catch (error) {
      trouble = (error as Error).message;
    }
  }

  for (const [index, { letter, plan, case: tried, why }] of opinions.entries()) {
    const room = result?.rooms.find((each) => each.letter === letter);
    memory.saveTreatment(id, {
      attempt: attempt + index,
      diagnosis: `${inTheatre(letter)}. ${plan.decision === "none" ? "" : plan.diagnosis}`.trim().slice(0, 600),
      patch: tried?.patch.diff ?? null,
      patchHash: tried?.patch.hash ?? null,
      verdict: room?.verdict ?? null,
      note: why ?? (room?.verdict ? null : `This theatre couldn't be used. ${trouble}`.trim()),
      broken: room?.broken ?? [],
      before,
      after: result?.runs.get(letter) ?? null,
    });
    ward.log(`Bed ${patient.bed}: ${inTheatre(letter)}: ${room?.verdict ?? why ?? "couldn't be used"}`);
  }
  await ward.board.changed();

  if (result && !result.untouched) throw new ReversalFailed("The original changed while its copies were being treated");
  if (cases.length === 0) return { url: null, reason: "I asked for three opinions, and none of them could go to theatre." };
  const chosen = result?.chosen;
  if (!chosen) return { url: null, reason: `I then treated ${cases.length === 1 ? "a copy" : `${cases.length} copies at the same time`}, and nothing worked well enough to keep.` };

  const winner = opinions.find(({ letter }) => letter === chosen)!;
  if (winner.plan.decision !== "treat") throw new Error("The chosen treatment has no plan");
  const admission = memory.admission(roundId, patient.id)!;
  const url = await openRecoveryPull(ward, patient, {
    admission,
    base: commit,
    patch: winner.case!.patch,
    title: winner.plan.prTitle,
    summary: `${winner.plan.prSummary}\n\nMy first treatment didn't work, so I treated ${cases.length} copies of this repo at the same time. This is the safest one that worked. The copies have been discarded.`,
    diagnosis: winner.plan.diagnosis,
    before,
    after: result!.runs.get(chosen)!,
    attempt: attempt + opinions.length - 1,
    readmittedFrom: memory.readmissionOf(admission),
  });
  memory.setLink(id, url);
  return { url, reason: `My first treatment didn't work, so I tried ${cases.length} at once on copies. ${inTheatre(chosen)}, was the safest that worked.` };
}

/** Restores the baseline and proves it. Never skipped or cut short to save time. */
async function reverse(ward: Ward, { id, patient }: Case, baseline: Baseline, sourceHash: string | null): Promise<void> {
  const { memory, theatre, limits } = ward;
  await ward.board.restoring(true);
  const { evidence, problem } = await putBack(theatre, baseline, sourceHash, limits);
  memory.setEvidence(id, evidence);
  await ward.board.restoring(false);
  if (problem) throw new ReversalFailed(problem);
  ward.log(`Bed ${patient.bed}: reversed, and all four checks passed`);
}

/** Closes off operations that a crash left half-done. They're never picked up in the middle. */
export async function closeInterrupted(ward: Ward, patients: WardPatient[]): Promise<void> {
  const unfinished = ward.memory.unfinishedAdmissions();
  if (unfinished.length === 0) return;
  await cleanTheatre(ward);
  for (const { id, roundId, patientId } of unfinished) {
    ward.memory.closeAdmission(id, "ABANDONED", "The operation was interrupted", ward.now());
    const patient = patients.find((each) => each.id === patientId);
    if (!patient) continue;
    const sent = await bleepOutcome(ward, patient, ward.memory.admission(roundId, patientId)!);
    if (sent) ward.memory.setLink(id, sent.url);
  }
}

function bleepOutcome(ward: Ward, patient: WardPatient, admission: Admission) {
  const treatments = ward.memory.treatments(admission.id);
  const paragraphs = [defuse(admission.reason ?? "")];
  for (const treatment of treatments) {
    paragraphs.push(`### Attempt ${treatment.attempt}`);
    if (treatment.diagnosis) paragraphs.push(`**Diagnosis (Claude's opinion):** ${defuse(treatment.diagnosis)}`);
    if (treatment.patch) paragraphs.push(quoteDiff(treatment.patch));
    if (treatment.before && treatment.after) {
      const [before, after] = [countTests(treatment.before), countTests(treatment.after)];
      paragraphs.push(`**Result:** ${treatment.verdict}. ${before.passed} of ${before.total} tests passed before, and ${after.passed} of ${after.total} after.`);
    }
    if (treatment.broken.length > 0) paragraphs.push(`**It broke:**\n\n${quoteLog(treatment.broken.join("\n"))}`);
    if (treatment.note) paragraphs.push(`**Not applied or not finished:** ${defuse(treatment.note)}`);
  }
  if (admission.evidence) {
    const mark = (ok: boolean) => (ok ? "Yes" : "**No**");
    const { restarted, markerGone, sourceMatches, testsMatch } = admission.evidence;
    paragraphs.push(
      [
        "### Was it put back?",
        "",
        "| Check | Passed |",
        "|---|---|",
        `| Theatre restarted | ${mark(restarted)} |`,
        `| Contamination marker gone | ${mark(markerGone)} |`,
        `| Source identical | ${mark(sourceMatches)} |`,
        `| Tests match the baseline | ${mark(testsMatch)} |`,
      ].join("\n"),
    );
  }
  paragraphs.push(`Commit \`${admission.commit}\`, admission \`${admission.id}\`.`);

  const titles = {
    // One reason for both, so a problem that is referred one night and reversed the next has one bleep.
    REVERSED: ["needs-a-person", "I couldn't fix this build, and I've put it back as I found it"],
    REFERRED: ["needs-a-person", "This build needs a person"],
    NOT_REPRODUCED: ["not-reproduced", "This build fails in CI but not in theatre"],
    ABANDONED: ["abandoned", "I had to abandon an operation"],
  } as const;
  const [reason, title] = titles[admission.outcome as keyof typeof titles];
  return bleep(ward, patient, admission.roundId, reason, admission.signature, title, paragraphs);
}
