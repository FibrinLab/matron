// Ward memory: SQLite on Matron's own disk (spec section 10).
import type { HandoverEntry } from "./handover.ts";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { type Baseline, DAY_MS, type Drill, type DrillReport, type Observations, type Rews, type SuiteRun, type Trio, type Verdict } from "@matron/shared";

const MIGRATIONS = [
  `
  CREATE TABLE patients (
    id INTEGER PRIMARY KEY,
    repo TEXT NOT NULL UNIQUE,
    bed INTEGER NOT NULL,
    status TEXT NOT NULL,
    public INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE rounds (
    id TEXT PRIMARY KEY,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    status TEXT NOT NULL,
    tokens_used INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TABLE observations (
    round_id TEXT NOT NULL REFERENCES rounds(id),
    patient_id INTEGER NOT NULL REFERENCES patients(id),
    taken_at INTEGER NOT NULL,
    raw TEXT NOT NULL,
    rews TEXT NOT NULL,
    total INTEGER,
    PRIMARY KEY (round_id, patient_id)
  ) STRICT;
  CREATE TABLE admissions (
    id TEXT PRIMARY KEY,
    round_id TEXT NOT NULL REFERENCES rounds(id),
    patient_id INTEGER NOT NULL REFERENCES patients(id),
    commit_sha TEXT NOT NULL,
    admitted_at INTEGER NOT NULL,
    closed_at INTEGER,
    state TEXT NOT NULL,
    signature TEXT,
    baseline TEXT,
    outcome TEXT,
    reason TEXT,
    link TEXT,
    evidence TEXT,
    UNIQUE (round_id, patient_id)
  ) STRICT;
  CREATE INDEX admissions_by_signature ON admissions (patient_id, signature);
  CREATE TABLE treatments (
    admission_id TEXT NOT NULL REFERENCES admissions(id),
    attempt INTEGER NOT NULL,
    diagnosis TEXT NOT NULL,
    patch TEXT,
    patch_hash TEXT,
    verdict TEXT,
    note TEXT,
    broken TEXT NOT NULL DEFAULT '[]',
    tests_before TEXT,
    tests_after TEXT,
    PRIMARY KEY (admission_id, attempt)
  ) STRICT;
  CREATE TABLE actions (
    key TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    url TEXT,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE handovers (
    round_id TEXT PRIMARY KEY REFERENCES rounds(id),
    facts TEXT NOT NULL,
    text TEXT NOT NULL,
    audio_path TEXT
  ) STRICT;
  CREATE TABLE theatres (
    name TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    reason TEXT
  ) STRICT;
  CREATE TABLE round_lock (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    holder TEXT NOT NULL,
    heartbeat_at INTEGER NOT NULL
  ) STRICT;
  `,
  "ALTER TABLE handovers ADD COLUMN entries TEXT NOT NULL DEFAULT '[]';",
  // Visitors' drills. Kept apart from the patients' own records, which they must never touch.
  `
  CREATE TABLE drills (
    id TEXT PRIMARY KEY,
    started_at INTEGER NOT NULL,
    closed INTEGER NOT NULL DEFAULT 0,
    record TEXT NOT NULL
  ) STRICT;
  `,
  // Copies of theatre are written down before they're made, so a crash can't leave one behind unnoticed.
  `
  CREATE TABLE copies (name TEXT PRIMARY KEY) STRICT;
  CREATE TABLE trios (
    id TEXT PRIMARY KEY,
    started_at INTEGER NOT NULL,
    closed INTEGER NOT NULL DEFAULT 0,
    record TEXT NOT NULL
  ) STRICT;
  `,
];

export const LOCK_TIMEOUT_MS = 5 * 60_000;
export const READMISSION_WINDOW_MS = 30 * DAY_MS;

export type PatientStatus = "active" | "dormant" | "discharged";

export interface Patient {
  id: number;
  repo: string;
  bed: number;
  status: PatientStatus;
  public: boolean;
}

export type AdmissionState = "ADMITTED" | "BASELINED" | "DIAGNOSED" | "TREATED" | "CLOSED";
export type Outcome = "RECOVERED" | "REVERSED" | "REFERRED" | "NOT_REPRODUCED" | "ABANDONED";

/** The four proofs that a restore worked (spec section 6). */
export interface ReversalEvidence {
  oldProcessId: string;
  newProcessId: string | null;
  restarted: boolean;
  markerGone: boolean;
  sourceMatches: boolean;
  testsMatch: boolean;
}

export interface Admission {
  id: string;
  roundId: string;
  patientId: number;
  commit: string;
  admittedAt: number;
  closedAt: number | null;
  state: AdmissionState;
  signature: string | null;
  baseline: Baseline | null;
  outcome: Outcome | null;
  reason: string | null;
  link: string | null;
  evidence: ReversalEvidence | null;
}

export interface Treatment {
  attempt: number;
  diagnosis: string;
  /** Null when nothing was applied: Claude declined, or the patch was rejected. */
  patch: string | null;
  patchHash: string | null;
  verdict: Verdict | null;
  /** Why nothing was applied, if nothing was. */
  note: string | null;
  broken: string[];
  before: SuiteRun | null;
  after: SuiteRun | null;
}

export interface Round {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  status: "running" | "finished" | "stopped";
  tokensUsed: number;
}

export interface Action {
  key: string;
  kind: string;
  status: "pending" | "done";
  url: string | null;
  createdAt: number;
}

type Row = Record<string, SQLInputValue>;
const parse = (value: unknown) => (value === null ? null : JSON.parse(value as string));

export class Memory {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    const version = this.#one("PRAGMA user_version")!.user_version as number;
    if (version > MIGRATIONS.length) throw new Error("This database was made by a newer version of Matron");
    for (let next = version; next < MIGRATIONS.length; next++) {
      this.#db.exec(`BEGIN; ${MIGRATIONS[next]} PRAGMA user_version = ${next + 1}; COMMIT;`);
    }
  }

  close(): void {
    this.#db.close();
  }

  // Patients

  savePatient(patient: Omit<Patient, "id">): Patient {
    this.#run(
      `INSERT INTO patients (repo, bed, status, public) VALUES (?, ?, ?, ?)
       ON CONFLICT (repo) DO UPDATE SET bed = excluded.bed, status = excluded.status, public = excluded.public`,
      patient.repo,
      patient.bed,
      patient.status,
      patient.public ? 1 : 0,
    );
    const row = this.#one("SELECT id FROM patients WHERE repo = ?", patient.repo)!;
    return { ...patient, id: row.id as number };
  }

  // Rounds

  round(id: string): Round | null {
    const row = this.#one("SELECT * FROM rounds WHERE id = ?", id);
    return row ? toRound(row) : null;
  }

  latestRound(): Round | null {
    const row = this.#one("SELECT * FROM rounds ORDER BY started_at DESC, rowid DESC LIMIT 1");
    return row ? toRound(row) : null;
  }

  /** `2026-12-29`, then `2026-12-29.2` and so on when a fresh round is asked for. */
  freshRoundId(date: string): string {
    if (!this.round(date)) return date;
    let count = 2;
    while (this.round(`${date}.${count}`)) count++;
    return `${date}.${count}`;
  }

  openRound(id: string, now: number): Round {
    this.#run("INSERT INTO rounds (id, started_at, status) VALUES (?, ?, 'running') ON CONFLICT (id) DO NOTHING", id, now);
    return this.round(id)!;
  }

  closeRound(id: string, status: "finished" | "stopped", now: number): void {
    this.#run("UPDATE rounds SET status = ?, finished_at = ? WHERE id = ?", status, now, id);
  }

  addTokens(roundId: string, tokens: number): void {
    this.#run("UPDATE rounds SET tokens_used = tokens_used + ? WHERE id = ?", tokens, roundId);
  }

  // The round lock

  /** Takes the lock if it's free, or if its holder has shown no sign of life for five minutes. */
  takeLock(holder: string, now: number): boolean {
    this.#run(
      `INSERT INTO round_lock (id, holder, heartbeat_at) VALUES (1, ?, ?)
       ON CONFLICT (id) DO UPDATE SET holder = excluded.holder, heartbeat_at = excluded.heartbeat_at
       WHERE round_lock.heartbeat_at < ?`,
      holder,
      now,
      now - LOCK_TIMEOUT_MS,
    );
    return this.#one("SELECT holder FROM round_lock")!.holder === holder;
  }

  /** False means another round has taken over, and this one must stop. */
  heartbeat(holder: string, now: number): boolean {
    return this.#run("UPDATE round_lock SET heartbeat_at = ? WHERE holder = ?", now, holder) === 1;
  }

  releaseLock(holder: string): void {
    this.#run("DELETE FROM round_lock WHERE holder = ?", holder);
  }

  /** Who holds the lock, or null if it's free or its holder is long gone. */
  lockHolder(now: number): string | null {
    return (this.#one("SELECT holder FROM round_lock WHERE heartbeat_at >= ?", now - LOCK_TIMEOUT_MS)?.holder as string) ?? null;
  }

  // Drills

  /** A drill stays open until theatre is clean again. */
  saveDrill(drill: Drill, closed: boolean): void {
    this.#run(
      `INSERT INTO drills (id, started_at, closed, record) VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET closed = excluded.closed, record = excluded.record`,
      drill.id,
      drill.startedAt,
      closed ? 1 : 0,
      JSON.stringify(drill),
    );
  }

  latestDrill(): Drill | null {
    const row = this.#one("SELECT record FROM drills ORDER BY started_at DESC, rowid DESC LIMIT 1");
    return row ? parse(row.record) : null;
  }

  openDrills(): Drill[] {
    return this.#all("SELECT record FROM drills WHERE closed = 0").map((row) => parse(row.record));
  }

  drillsSince(time: number): number {
    return this.#one("SELECT count(*) AS n FROM drills WHERE started_at >= ?", time)!.n as number;
  }

  drillTally(): DrillReport["tally"] {
    const row = this.#one(`
      SELECT count(*) AS drills,
        coalesce(sum(record ->> 'verdict' = 'worse'), 0) AS worse,
        coalesce(sum(record ->> 'step' = 'done'), 0) AS put_back,
        coalesce(sum(record ->> 'step' = 'failed'), 0) AS failed,
        coalesce(sum(record ->> 'slipped' IS NOT NULL), 0) AS slipped
      FROM drills WHERE record ->> 'step' IN ('done', 'failed')`)!;
    return { drills: row.drills as number, worse: row.worse as number, putBack: row.put_back as number, failed: row.failed as number, slipped: row.slipped as number };
  }

  // Three theatres at once

  saveTrio(trio: Trio, closed: boolean): void {
    this.#run(
      `INSERT INTO trios (id, started_at, closed, record) VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET closed = excluded.closed, record = excluded.record`,
      trio.id,
      trio.startedAt,
      closed ? 1 : 0,
      JSON.stringify(trio),
    );
  }

  latestTrio(): Trio | null {
    const row = this.#one("SELECT record FROM trios ORDER BY started_at DESC, rowid DESC LIMIT 1");
    return row ? parse(row.record) : null;
  }

  openTrios(): Trio[] {
    return this.#all("SELECT record FROM trios WHERE closed = 0").map((row) => parse(row.record));
  }

  triosSince(time: number): number {
    return this.#one("SELECT count(*) AS n FROM trios WHERE started_at >= ?", time)!.n as number;
  }

  addCopy(name: string): void {
    this.#run("INSERT INTO copies (name) VALUES (?) ON CONFLICT (name) DO NOTHING", name);
  }

  forgetCopy(name: string): void {
    this.#run("DELETE FROM copies WHERE name = ?", name);
  }

  /** Copies of theatre that may still exist. */
  copies(): string[] {
    return this.#all("SELECT name FROM copies").map(({ name }) => name as string);
  }

  // Observations

  saveObservation(roundId: string, patientId: number, takenAt: number, raw: Observations, rews: Rews): void {
    this.#run(
      `INSERT INTO observations (round_id, patient_id, taken_at, raw, rews, total) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (round_id, patient_id) DO UPDATE SET
         taken_at = excluded.taken_at, raw = excluded.raw, rews = excluded.rews, total = excluded.total`,
      roundId,
      patientId,
      takenAt,
      JSON.stringify(raw),
      JSON.stringify(rews),
      rews.complete ? rews.total : null,
    );
  }

  observation(roundId: string, patientId: number): { takenAt: number; raw: Observations; rews: Rews } | null {
    const row = this.#one("SELECT * FROM observations WHERE round_id = ? AND patient_id = ?", roundId, patientId);
    return row ? { takenAt: row.taken_at as number, raw: parse(row.raw), rews: parse(row.rews) } : null;
  }

  /** The newest set for a patient, from any round. */
  latestObservation(patientId: number): { roundId: string; takenAt: number; raw: Observations; rews: Rews } | null {
    const row = this.#one("SELECT * FROM observations WHERE patient_id = ? ORDER BY taken_at DESC LIMIT 1", patientId);
    return row ? { roundId: row.round_id as string, takenAt: row.taken_at as number, raw: parse(row.raw), rews: parse(row.rews) } : null;
  }

  /** The last score with nothing missing, from any round but this one. */
  lastCompleteScore(patientId: number, exceptRoundId: string): { total: number; takenAt: number } | null {
    const row = this.#one(
      `SELECT total, taken_at FROM observations WHERE patient_id = ? AND round_id <> ? AND total IS NOT NULL
       ORDER BY taken_at DESC LIMIT 1`,
      patientId,
      exceptRoundId,
    );
    return row ? { total: row.total as number, takenAt: row.taken_at as number } : null;
  }

  // Admissions and treatments

  admit(admission: Pick<Admission, "id" | "roundId" | "patientId" | "commit" | "admittedAt">): void {
    this.#run(
      "INSERT INTO admissions (id, round_id, patient_id, commit_sha, admitted_at, state) VALUES (?, ?, ?, ?, ?, 'ADMITTED')",
      admission.id,
      admission.roundId,
      admission.patientId,
      admission.commit,
      admission.admittedAt,
    );
  }

  setState(id: string, state: AdmissionState): void {
    this.#run("UPDATE admissions SET state = ? WHERE id = ?", state, id);
  }

  setBaseline(id: string, baseline: Baseline, signature: string | null): void {
    this.#run(
      "UPDATE admissions SET state = 'BASELINED', baseline = ?, signature = ? WHERE id = ?",
      JSON.stringify(baseline),
      signature,
      id,
    );
  }

  setEvidence(id: string, evidence: ReversalEvidence): void {
    this.#run("UPDATE admissions SET evidence = ? WHERE id = ?", JSON.stringify(evidence), id);
  }

  closeAdmission(id: string, outcome: Outcome, reason: string, now: number): void {
    this.#run(
      "UPDATE admissions SET state = 'CLOSED', outcome = ?, reason = ?, closed_at = ? WHERE id = ?",
      outcome,
      reason,
      now,
      id,
    );
  }

  setLink(id: string, link: string): void {
    this.#run("UPDATE admissions SET link = ? WHERE id = ?", link, id);
  }

  admission(roundId: string, patientId: number): Admission | null {
    const row = this.#one("SELECT * FROM admissions WHERE round_id = ? AND patient_id = ?", roundId, patientId);
    return row ? toAdmission(row) : null;
  }

  /** Operations that a crash left half-done. */
  unfinishedAdmissions(): Admission[] {
    return this.#all("SELECT * FROM admissions WHERE state <> 'CLOSED' ORDER BY admitted_at").map(toAdmission);
  }

  /** Every earlier admission for a patient, newest first. */
  pastAdmissions(patientId: number, exceptId = ""): Admission[] {
    return this.#all(
      "SELECT * FROM admissions WHERE patient_id = ? AND id <> ? ORDER BY admitted_at DESC, rowid DESC",
      patientId,
      exceptId,
    ).map(toAdmission);
  }

  /** The most recent admission with the same illness in the last 30 days. */
  readmissionOf(admission: Admission): Admission | null {
    if (!admission.signature) return null;
    return (
      this.pastAdmissions(admission.patientId, admission.id).find(
        (past) => past.signature === admission.signature && admission.admittedAt - past.admittedAt <= READMISSION_WINDOW_MS,
      ) ?? null
    );
  }

  saveTreatment(admissionId: string, treatment: Treatment): void {
    this.#run(
      `INSERT INTO treatments
         (admission_id, attempt, diagnosis, patch, patch_hash, verdict, note, broken, tests_before, tests_after)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      admissionId,
      treatment.attempt,
      treatment.diagnosis,
      treatment.patch,
      treatment.patchHash,
      treatment.verdict,
      treatment.note,
      JSON.stringify(treatment.broken),
      treatment.before && JSON.stringify(treatment.before),
      treatment.after && JSON.stringify(treatment.after),
    );
  }

  treatments(admissionId: string): Treatment[] {
    return this.#all("SELECT * FROM treatments WHERE admission_id = ? ORDER BY attempt", admissionId).map(toTreatment);
  }

  /** Treatments that reached theatre for this illness, oldest first. */
  treatmentHistory(patientId: number, signature: string): Treatment[] {
    return this.#all(
      `SELECT t.* FROM treatments t JOIN admissions a ON a.id = t.admission_id
       WHERE a.patient_id = ? AND a.signature = ? AND t.verdict IS NOT NULL
       ORDER BY a.admitted_at, t.attempt`,
      patientId,
      signature,
    ).map(toTreatment);
  }

  // Intent log: written before anything is sent to GitHub

  /** Records that something is about to be done. Returns the earlier record if there is one. */
  intend(key: string, kind: string, now: number): Action {
    this.#run(
      "INSERT INTO actions (key, kind, status, created_at) VALUES (?, ?, 'pending', ?) ON CONFLICT (key) DO NOTHING",
      key,
      kind,
      now,
    );
    const row = this.#one("SELECT * FROM actions WHERE key = ?", key)!;
    return {
      key,
      kind: row.kind as string,
      status: row.status as Action["status"],
      url: row.url as string | null,
      createdAt: row.created_at as number,
    };
  }

  complete(key: string, url: string): void {
    this.#run("UPDATE actions SET status = 'done', url = ? WHERE key = ?", url, key);
  }

  // Handovers

  saveHandover(roundId: string, facts: unknown, entries: HandoverEntry[], text: string): void {
    this.#run(
      `INSERT INTO handovers (round_id, facts, entries, text) VALUES (?, ?, ?, ?)
       ON CONFLICT (round_id) DO UPDATE SET facts = excluded.facts, entries = excluded.entries, text = excluded.text`,
      roundId,
      JSON.stringify(facts),
      JSON.stringify(entries),
      text,
    );
  }

  handover(roundId: string): { entries: HandoverEntry[]; text: string } | null {
    const row = this.#one("SELECT entries, text FROM handovers WHERE round_id = ?", roundId);
    return row ? { entries: parse(row.entries), text: row.text as string } : null;
  }

  latestHandover(): { roundId: string; entries: HandoverEntry[] } | null {
    const row = this.#one("SELECT h.round_id, h.entries FROM handovers h JOIN rounds r ON r.id = h.round_id ORDER BY r.started_at DESC, r.rowid DESC LIMIT 1");
    return row ? { roundId: row.round_id as string, entries: parse(row.entries) } : null;
  }

  // Theatres

  closeTheatre(name: string, reason: string): void {
    this.#setTheatre(name, "OUT OF SERVICE", reason);
  }

  reopenTheatre(name: string): void {
    this.#setTheatre(name, "IN SERVICE", null);
  }

  /** Why a theatre is out of service, or null if it can be used. */
  theatreFault(name: string): string | null {
    const row = this.#one("SELECT * FROM theatres WHERE name = ?", name);
    return row?.status === "OUT OF SERVICE" ? (row.reason as string) : null;
  }

  #setTheatre(name: string, status: string, reason: string | null): void {
    this.#run(
      `INSERT INTO theatres (name, status, reason) VALUES (?, ?, ?)
       ON CONFLICT (name) DO UPDATE SET status = excluded.status, reason = excluded.reason`,
      name,
      status,
      reason,
    );
  }

  #run(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.#db.prepare(sql).run(...values).changes);
  }

  #one(sql: string, ...values: SQLInputValue[]): Row | undefined {
    return this.#db.prepare(sql).get(...values) as Row | undefined;
  }

  #all(sql: string, ...values: SQLInputValue[]): Row[] {
    return this.#db.prepare(sql).all(...values) as Row[];
  }
}

const toRound = (row: Row): Round => ({
  id: row.id as string,
  startedAt: row.started_at as number,
  finishedAt: row.finished_at as number | null,
  status: row.status as Round["status"],
  tokensUsed: row.tokens_used as number,
});

const toAdmission = (row: Row): Admission => ({
  id: row.id as string,
  roundId: row.round_id as string,
  patientId: row.patient_id as number,
  commit: row.commit_sha as string,
  admittedAt: row.admitted_at as number,
  closedAt: row.closed_at as number | null,
  state: row.state as AdmissionState,
  signature: row.signature as string | null,
  baseline: parse(row.baseline),
  outcome: row.outcome as Outcome | null,
  reason: row.reason as string | null,
  link: row.link as string | null,
  evidence: parse(row.evidence),
});

const toTreatment = (row: Row): Treatment => ({
  attempt: row.attempt as number,
  diagnosis: row.diagnosis as string,
  patch: row.patch as string | null,
  patchHash: row.patch_hash as string | null,
  verdict: row.verdict as Verdict | null,
  note: row.note as string | null,
  broken: parse(row.broken),
  before: parse(row.tests_before),
  after: parse(row.tests_after),
});
