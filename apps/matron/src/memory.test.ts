import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { DAY_MS, type Observations, scoreRews } from "@matron/shared";
import { LOCK_TIMEOUT_MS, Memory, type Treatment } from "./memory.ts";

const dir = mkdtempSync(join(tmpdir(), "matron-memory-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const now = Date.parse("2026-12-29T03:00:00Z");
const pudding = { repo: "ward/pudding", bed: 2, status: "active", public: true } as const;
const well: Observations = {
  ci: { latest: "passed", failedRuns7d: 0, history: [] },
  oldestCriticalIssueHours: null,
  oldestDependencyPrDays: null,
  stalestPrDays: null,
  daysSinceCommit: 0,
};
const treatment: Treatment = {
  attempt: 1, diagnosis: "rounding", patch: "diff", patchHash: "h1", verdict: "worse", note: null, broken: ["a"], before: null, after: null,
};

let memory: Memory;
beforeEach(() => (memory = new Memory(":memory:")));

function admit(id: string, roundId: string, at: number, signature = "sig"): void {
  const patient = memory.savePatient(pudding);
  memory.openRound(roundId, at);
  memory.admit({ id, roundId, patientId: patient.id, commit: "c", admittedAt: at });
  memory.setBaseline(id, { targets: ["t"], passing: [], flaky: [] }, signature);
}

test("everything survives a restart", () => {
  const path = join(dir, "ward.sqlite");
  memory = new Memory(path);
  admit("a1", "2026-12-29", now);
  memory.saveTreatment("a1", treatment);
  memory.closeAdmission("a1", "REVERSED", "made it worse", now + 1);
  memory.close();

  memory = new Memory(path);
  const admission = memory.admission("2026-12-29", 1)!;
  assert.deepEqual([admission.outcome, admission.signature, admission.baseline?.targets], ["REVERSED", "sig", ["t"]]);
  assert.deepEqual(memory.treatments("a1"), [treatment]);
  memory.close();
});

describe("the round lock", () => {
  test("keeps a second round out while the first is alive", () => {
    assert.ok(memory.takeLock("one", now));
    assert.ok(!memory.takeLock("two", now + 1));
    assert.ok(memory.heartbeat("one", now + LOCK_TIMEOUT_MS));
    assert.ok(!memory.takeLock("two", now + LOCK_TIMEOUT_MS + 1));
  });

  test("a stale lock is taken over, and the old holder finds out", () => {
    memory.takeLock("one", now);
    assert.ok(!memory.takeLock("two", now + LOCK_TIMEOUT_MS));
    assert.ok(memory.takeLock("two", now + LOCK_TIMEOUT_MS + 1));
    assert.ok(!memory.heartbeat("one", now + LOCK_TIMEOUT_MS + 2));
    memory.releaseLock("one");
    assert.ok(!memory.takeLock("three", now + LOCK_TIMEOUT_MS + 3));
  });

  test("a released lock is free", () => {
    memory.takeLock("one", now);
    memory.releaseLock("one");
    assert.ok(memory.takeLock("two", now));
  });
});

test("fresh rounds are numbered from 2", () => {
  assert.equal(memory.freshRoundId("2026-12-29"), "2026-12-29");
  memory.openRound("2026-12-29", now);
  assert.equal(memory.freshRoundId("2026-12-29"), "2026-12-29.2");
  memory.openRound("2026-12-29.2", now);
  assert.equal(memory.freshRoundId("2026-12-29"), "2026-12-29.3");
});

test("the last complete score skips rounds where something was missing", () => {
  const patient = memory.savePatient(pudding);
  const sick: Observations = { ...well, ci: { latest: "failed", failedRuns7d: 3, history: [] } };
  const overdue: Observations = { ...well, ci: "overdue" };
  for (const [day, obs] of [sick, overdue, well].entries()) {
    const id = `r${day}`;
    memory.openRound(id, now + day);
    memory.saveObservation(id, patient.id, now + day, obs, scoreRews(obs));
  }
  assert.deepEqual(memory.lastCompleteScore(patient.id, "r2"), { total: 5, takenAt: now });
});

test("an intent is recorded once, and remembers where it ended up", () => {
  assert.equal(memory.intend("bleep:1", "bleep", now).status, "pending");
  memory.complete("bleep:1", "https://example.test/1");
  const again = memory.intend("bleep:1", "bleep", now + DAY_MS);
  assert.deepEqual([again.status, again.url, again.createdAt], ["done", "https://example.test/1", now]);
});

describe("readmission", () => {
  test("is the same illness within 30 days", () => {
    admit("old", "r1", now - 30 * DAY_MS);
    admit("new", "r2", now);
    assert.equal(memory.readmissionOf(memory.admission("r2", 1)!)?.id, "old");
  });

  test("isn't an older admission, or a different illness", () => {
    admit("ancient", "r0", now - 31 * DAY_MS);
    admit("other", "r1", now - DAY_MS, "different");
    admit("new", "r2", now);
    assert.equal(memory.readmissionOf(memory.admission("r2", 1)!), null);
  });

  test("past treatments for the illness are remembered, but not ones that were never applied", () => {
    admit("old", "r1", now);
    memory.saveTreatment("old", treatment);
    memory.saveTreatment("old", { ...treatment, attempt: 2, patch: null, patchHash: null, verdict: null, note: "declined" });
    assert.deepEqual(memory.treatmentHistory(1, "sig"), [treatment]);
    assert.deepEqual(memory.treatmentHistory(1, "different"), []);
  });
});

test("unfinished admissions are the ones a crash left open", () => {
  admit("a", "r1", now);
  admit("b", "r2", now + 1);
  memory.closeAdmission("a", "RECOVERED", "", now);
  assert.deepEqual(memory.unfinishedAdmissions().map(({ id }) => id), ["b"]);
});

test("a theatre out of service stays that way until it is reopened", () => {
  assert.equal(memory.theatreFault("theatre-1"), null);
  memory.closeTheatre("theatre-1", "tests don't match");
  assert.equal(memory.theatreFault("theatre-1"), "tests don't match");
  memory.reopenTheatre("theatre-1");
  assert.equal(memory.theatreFault("theatre-1"), null);
});
