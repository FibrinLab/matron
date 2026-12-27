import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { readConfig } from "./config.ts";
import { type HandoverFacts, type PatientFacts, isSafeRemark, stockRemark, writeHandover } from "./handover.ts";

const patient: PatientFacts = {
  bed: 2, repo: "ward/pudding", status: "unwell", total: 2, trend: "rising", findings: ["repeated-failures"], monitored: true,
  lastKnown: null, operation: null, notTreated: null, bleep: null, lastPull: null,
};
const facts = (change: Partial<PatientFacts> = {}): HandoverFacts => ({ roundId: "2026-12-29", patients: [{ ...patient, ...change }], theatreFault: null });
const saying = (text: string) => ({ remark: async () => ({ text, tokens: 7 }) });

describe("remarks", () => {
  test("a good one is used, and its tokens are counted", async () => {
    const { text, tokens } = await writeHandover(facts(), saying("I expected better."));
    assert.match(text, /> I expected better\./);
    assert.equal(tokens, 7);
  });

  for (const bad of ["Bed 3 is fine", "see https://x.test", "ask @akan", "go to evil.com", "x".repeat(201), "", "two\nlines", "<b>hi</b>"]) {
    test(`${JSON.stringify(bad.slice(0, 20))} is replaced by a stock line`, async () => {
      assert.ok(!isSafeRemark(bad));
      const { text } = await writeHandover(facts(), saying(bad));
      assert.ok(text.includes(`> ${stockRemark(patient)}`));
    });
  }

  test("Claude being away doesn't stop the handover", async () => {
    const { text } = await writeHandover(facts(), { remark: () => Promise.reject(new Error("503")) });
    assert.ok(text.includes(stockRemark(patient)));
  });

  test("every stock line passes its own rules", () => {
    for (const outcome of ["RECOVERED", "REVERSED", "REFERRED", "NOT_REPRODUCED", "ABANDONED"] as const) {
      const operation = { outcome, reason: "", link: null, diagnosis: null, flaky: [], attempts: 1, readmittedAfterMs: null, provedReversal: true };
      assert.ok(isSafeRemark(stockRemark({ ...patient, operation })));
    }
  });
});

describe("facts", () => {
  test("a repo with no CI is never reported as simply stable", async () => {
    const { text } = await writeHandover(facts({ status: "stable", total: 0, trend: null, findings: [], monitored: false }), null);
    assert.match(text, /Not monitored: there is no CI/);
  });

  test("what you did with the last pull request", async () => {
    const lastPull = { url: "https://x.test/1", ageDays: 3 };
    assert.match((await writeHandover(facts({ lastPull: { ...lastPull, state: "merged" } }), null)).text, /You merged my last/);
    assert.match((await writeHandover(facts({ lastPull: { ...lastPull, state: "closed" } }), null)).text, /closed my last pull request without/);
    assert.match((await writeHandover(facts({ lastPull: { ...lastPull, state: "open" } }), null)).text, /3 days ago\. It has gone cold/);
  });
});

test("the ward's own config is valid", () => {
  const config = readConfig(fileURLToPath(new URL("../../../ward.config.json", import.meta.url)));
  assert.equal(config.patients.length, 3);
});
