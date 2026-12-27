import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { openTestWard } from "./local/test-ward.ts";
import { type RoundOptions, runRound } from "./round.ts";
import type { WardPatient } from "./ward.ts";

const DAY = 86_400_000;
let t: Awaited<ReturnType<typeof openTestWard>>;
let options: RoundOptions;
beforeEach(async () => {
  t = await openTestWard();
  options = { timezone: "Europe/London", voice: null, gateway: { baseUrl: "https://gateway.test", fetch: t.gateway } };
});
afterEach(() => t.close());

const round = (change: Partial<RoundOptions> = {}) => runRound(t.ward, t.patients, { ...options, ...change });
const repo = (bed: number) => t.fake.state[t.patients[bed - 1]!.repo]!;
const outcomes = (roundId: string) => t.patients.map((patient) => t.ward.memory.admission(roundId, patient.id)?.outcome ?? null);
const writes = () => t.fake.log.filter((line) => line.startsWith("POST")).length;

/** Stops both sick patients needing surgery, for tests about something else. */
const cure = (...beds: number[]) => beds.forEach((bed) => (repo(bed).runs = [{ ...repo(1).runs[0]!, conclusion: "success" }]));

test("a full round: Bed 1 is stable, Bed 2 recovers, Bed 3 is reversed, and a second run changes nothing", async () => {
  const first = await round();
  assert.ok(first.status === "finished");
  assert.equal(first.roundId, "2026-12-29");
  assert.deepEqual(outcomes("2026-12-29"), [null, "RECOVERED", "REVERSED"]);
  assert.deepEqual([repo(2).pulls.length, repo(2).issues.length, repo(3).pulls.length, repo(3).issues.length], [1, 0, 0, 1]);
  assert.match(first.handover, /Bed 2[\s\S]*Deteriorating, REWS 5[\s\S]*Review the pull request today: https:/);
  assert.match(first.handover, /Bed 3[\s\S]*made it worse, and was undone[\s\S]*all four checks passed[\s\S]*I made this worse\. I have put it back as I found it/);
  assert.match(first.handover, /Bed 1, ward\/patient-tinsel: stable, REWS 0/);
  assert.equal((await t.ward.theatre.health()).admission, null);

  const before = JSON.stringify(t.fake.state);
  const again = await round();
  assert.deepEqual(again, { status: "already-done", roundId: "2026-12-29", handover: first.handover });
  assert.equal(JSON.stringify(t.fake.state), before);
});

test("the next night: the waiting pull request is mentioned, and nothing is opened twice", async () => {
  await round();
  const sent = writes();
  t.clock.offset += DAY;
  const second = await round();
  assert.ok(second.status === "finished");
  // Bed 3's old treatment is refused as a repeat, so nothing is applied this time.
  assert.deepEqual(outcomes("2026-12-30"), [null, null, "REFERRED"]);
  assert.equal(writes(), sent);
  assert.match(second.handover, /I left you a pull request 1 day ago\. It has gone cold/);
  assert.match(second.handover, /Readmitted with the same complaint after 1 day/);
});

test("a round that was interrupted carries on, without repeating what's done", async () => {
  let fail = true;
  t.ward.log = (line) => {
    if (fail && line === "Bed 2: RECOVERED") {
      fail = false;
      throw new Error("Matron was killed");
    }
  };
  await assert.rejects(round(), /killed/);
  assert.equal(t.ward.memory.round("2026-12-29")!.status, "running");
  assert.equal((await round()).status, "finished");
  assert.deepEqual(outcomes("2026-12-29"), [null, "RECOVERED", "REVERSED"]);
  assert.equal(repo(2).pulls.length, 1);
});

describe("who gets treated", () => {
  test("the sickest goes first, and the list stops at the limit", async () => {
    t.ward.limits.operationsPerRound = 1;
    repo(3).issues.push({ number: 9, title: "", body: "", labels: ["critical"], state: "open", createdAt: t.ward.now() - 2 * DAY });
    const result = await round();
    assert.ok(result.status === "finished");
    assert.deepEqual(outcomes("2026-12-29"), [null, null, "REVERSED"]);
    assert.match(result.handover, /Tonight's operating list was full/);
    // One bleep for being critical, and one for the outcome.
    assert.equal(repo(3).issues.filter(({ number }) => number !== 9).length, 2);
  });

  test("a critical issue with a passing build is bleeped, not treated", async () => {
    cure(2, 3);
    repo(1).issues.push({ number: 9, title: "", body: "", labels: ["critical"], state: "open", createdAt: t.ward.now() - 2 * DAY });
    await round();
    assert.deepEqual(outcomes("2026-12-29"), [null, null, null]);
    assert.match(repo(1).issues[1]!.body, /no way to check a fix/);
  });

  test("a bleep that is still open isn't repeated, and its age is reported", async () => {
    cure(2, 3);
    repo(1).issues.push({ number: 9, title: "", body: "", labels: ["critical"], state: "open", createdAt: t.ward.now() - 2 * DAY });
    await round();
    t.clock.offset += 3 * DAY;
    const later = await round();
    assert.ok(later.status === "finished");
    assert.equal(repo(1).issues.length, 2);
    assert.match(later.handover, /ignored for 3 days/);
  });

  test("a failed GitHub call means obs overdue, with the last score, and no operation", async () => {
    cure(3);
    t.ward.memory.openRound("earlier", t.ward.now() - DAY);
    const obs = { ci: { latest: "failed" as const, failedRuns7d: 3, history: [] }, oldestCriticalIssueHours: null, oldestDependencyPrDays: null, stalestPrDays: null, daysSinceCommit: 0 };
    t.ward.memory.saveObservation("earlier", t.patients[1]!.id, t.ward.now() - DAY, obs, {
      complete: true, total: 5, red: true, status: "deteriorating", findings: ["main-build-failing"], monitored: true,
    });
    t.fake.fault = (_, path) => (path.includes("pudding/actions") ? 500 : null);
    const result = await round();
    assert.ok(result.status === "finished");
    assert.deepEqual(outcomes("2026-12-29"), [null, null, null]);
    assert.match(result.handover, /Obs overdue\. The last known REWS was 5, 1 day ago/);
  });

  test("a repo Matron can't treat is bleeped with the reason", async () => {
    cure(3);
    const { repo: name } = t.patients[1]!;
    const source = await t.ward.github.readSource(name, await t.ward.github.headCommit(name, "main"));
    const { runs } = repo(2);
    t.fake.addRepo(name, source.map((file) => (file.path === "package.json" ? { ...file, content: '{"scripts":{"test":"jest"}}' } : file)), []);
    repo(2).runs = runs;
    await round();
    assert.match(repo(2).issues[0]!.body, /doesn't use node --test/);
  });
});

describe("stopping", () => {
  test("if the gateway would let a merge through, nobody is touched", async () => {
    const result = await round({ gateway: { baseUrl: "https://gateway.test", fetch: t.fake.fetch } });
    assert.equal(result.status, "stopped");
    assert.deepEqual(outcomes("2026-12-29"), [null, null, null]);
    assert.match(repo(1).issues[0]!.title, /safety check failed/);
    // Once it's fixed, the same night's round can go ahead.
    cure(2, 3);
    assert.equal((await round()).status, "finished");
  });

  test("a second round can't start while one is running", async () => {
    cure(2, 3);
    const [one, two] = await Promise.all([round(), round()]);
    assert.deepEqual([one.status, two.status].sort(), ["busy", "finished"]);
  });

  test("a closed theatre takes nobody else that night, and is tried again the next", async () => {
    t.ward.memory.openRound("2026-12-29", t.ward.now());
    t.ward.memory.closeTheatre("theatre-1", "the tests don't match");
    const result = await round();
    assert.ok(result.status === "finished");
    assert.deepEqual(outcomes("2026-12-29"), [null, null, null]);
    assert.match(result.handover, /Theatre is out of service/);
    t.clock.offset += DAY;
    await round();
    assert.deepEqual(outcomes("2026-12-30"), [null, "RECOVERED", "REVERSED"]);
  });

  test("a discharged patient isn't looked at", async () => {
    const patients: WardPatient[] = t.patients.map((patient) => ({ ...patient, status: "discharged" }));
    await runRound(t.ward, patients, options);
    assert.deepEqual(t.fake.log, []);
  });
});
