// Builds the public snapshot field by field from what may be shown. It never
// starts from a private record and takes things away (spec section 11).
import { type BoardBed, type BoardSnapshot, HOUR_MS, type Rews, countTests, trend } from "@matron/shared";
import { remarkSeed, stockRemark } from "./handover.ts";
import { IN_THEATRE, pick } from "./lines.ts";
import type { Admission, Memory, Treatment } from "./memory.ts";
import type { WardPatient } from "./ward.ts";

export function buildSnapshot(
  memory: Memory,
  patients: WardPatient[],
  { mode, theatre, restoring, now }: { mode: BoardSnapshot["mode"]; theatre: string; restoring: boolean; now: number },
): BoardSnapshot {
  const round = memory.latestRound();
  const handover = memory.latestHandover();
  const visible = patients.filter((patient) => patient.status !== "discharged");
  const publicBeds = new Set(visible.filter((patient) => patient.public).map((patient) => patient.bed));
  const remarks = new Map(handover?.roundId === round?.id ? handover?.entries.map((entry) => [entry.bed, entry.remark]) : []);
  const inTheatre = round && visible.find((patient) => isOpen(memory.admission(round.id, patient.id)));

  return {
    mode,
    updatedAt: now,
    round: round && { id: round.id, status: round.status, startedAt: round.startedAt },
    theatre: {
      light: memory.theatreFault(theatre) !== null ? "OUT OF SERVICE" : restoring ? "RESTORING" : inTheatre ? "IN USE" : "VACANT",
      bed: inTheatre?.bed ?? null,
    },
    beds: visible.map((patient) => showBed(memory, patient, round?.id ?? null, remarks.get(patient.bed) ?? null, restoring, now)),
    handover: handover && {
      roundId: handover.roundId,
      entries: handover.entries.filter((entry) => publicBeds.has(entry.bed)),
    },
  };
}

const isOpen = (admission: Admission | null): boolean => admission !== null && admission.state !== "CLOSED";

function showBed(memory: Memory, patient: WardPatient, roundId: string | null, remark: string | null, restoring: boolean, now: number): BoardBed {
  const { bed, repo } = patient;
  const seen = memory.latestObservation(patient.id);
  const rews = seen?.rews ?? null;
  const status = !rews ? "waiting" : rews.complete ? rews.status : "obs overdue";
  if (!patient.public) return { private: true, bed, status };

  const admission = roundId ? memory.admission(roundId, patient.id) : null;
  const treatments = admission ? memory.treatments(admission.id) : [];
  const last = seen && memory.lastCompleteScore(patient.id, seen.roundId);
  const { evidence } = admission ?? {};
  return {
    private: false,
    bed,
    repo,
    status,
    total: rews?.complete ? rews.total : null,
    trend: rews?.complete ? trend(rews.total, last?.total ?? null) : null,
    findings: rews?.complete ? rews.findings : [],
    monitored: rews?.complete ? rews.monitored : true,
    lastKnown: last && { total: last.total, hoursAgo: Math.round((now - last.takenAt) / HOUR_MS) },
    ecg: seen && typeof seen.raw.ci === "object" ? seen.raw.ci.history : [],
    note: remark ?? describe(admission, treatments, status, rews, restoring, remarkSeed(roundId ?? "", bed)),
    link: admission?.link ? { kind: admission.link.includes("/pull/") ? "pull" : "bleep", url: admission.link } : null,
    operation: admission && {
      state: admission.state,
      outcome: admission.outcome,
      attempts: treatments.map(({ diagnosis, verdict, before, after }) => ({
        diagnosis,
        verdict,
        before: before && countTests(before),
        after: after && countTests(after),
      })),
      reversal: evidence
        ? {
            restarted: evidence.restarted,
            markerGone: evidence.markerGone,
            sourceMatches: evidence.sourceMatches,
            testsMatch: evidence.testsMatch,
          }
        : null,
    },
  };
}

function describe(
  admission: Admission | null,
  treatments: Treatment[],
  status: BoardBed["status"],
  rews: Rews | null,
  restoring: boolean,
  seed: string,
): string {
  if (status === "waiting") return pick(IN_THEATRE.waiting, seed);
  if (admission && !admission.outcome && admission.state !== "CLOSED") {
    const verdict = treatments.at(-1)?.verdict;
    if (admission.state !== "TREATED" || !restoring || !verdict) return pick(IN_THEATRE[admission.state], seed);
    return pick(verdict === "worse" ? IN_THEATRE.worse : IN_THEATRE.nothing, seed);
  }
  const { evidence, outcome } = admission ?? {};
  const provedReversal = Boolean(evidence?.restarted && evidence.markerGone && evidence.sourceMatches && evidence.testsMatch);
  const seen = rews?.complete ? rews : { monitored: true, findings: [] };
  return stockRemark({ operation: outcome ? { outcome, provedReversal } : null, status, monitored: seen.monitored, findings: seen.findings }, seed);
}
