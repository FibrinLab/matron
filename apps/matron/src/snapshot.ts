// Builds the public snapshot field by field from what may be shown. It never
// starts from a private record and takes things away (spec section 11).
import { type BoardBed, type BoardSnapshot, HOUR_MS, countTests, trend } from "@matron/shared";
import { stockRemark } from "./handover.ts";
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
    note: remark ?? describe(admission, treatments, status, rews?.complete ? rews.monitored : true, restoring),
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

function describe(admission: Admission | null, treatments: Treatment[], status: BoardBed["status"], monitored: boolean, restoring: boolean): string {
  if (status === "waiting") return "I haven't got to this one yet.";
  if (admission?.outcome) {
    const { evidence, outcome } = admission;
    const provedReversal = Boolean(evidence?.restarted && evidence.markerGone && evidence.sourceMatches && evidence.testsMatch);
    return stockRemark({ operation: { outcome, provedReversal }, status, monitored });
  }
  switch (admission?.state) {
    case "ADMITTED":
      return "Off to theatre. Nobody panic.";
    case "BASELINED":
      return "Baseline taken. Claude is reading the notes.";
    case "DIAGNOSED":
      return "We have a diagnosis. Whether it's right is another matter.";
    case "TREATED": {
      const verdict = treatments.at(-1)?.verdict;
      if (restoring && verdict === "worse") return "I've made this worse. I'm putting it back.";
      if (restoring && verdict) return "That did nothing. I'm putting it back.";
      return "Treatment is going in.";
    }
  }
  return stockRemark({ operation: null, status, monitored });
}
