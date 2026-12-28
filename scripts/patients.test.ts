// Checks that each demo patient has exactly the condition the demo relies on (spec section 13).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { TRIO } from "@matron/shared";

const patients = fileURLToPath(new URL("../patients", import.meta.url));

/** Runs a patient's tests and returns the names of those that fail. */
function failures(cwd: string): string[] {
  // Without this, the inner test run would think it was part of this one.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const { stdout } = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "test/**/*.test.ts"], { cwd, env, encoding: "utf8" });
  const tests = [...stdout.matchAll(/^ {4}(not ok|ok) \d+ - (.+)$/gm)];
  assert.ok(tests.length >= 3, `expected test results, got:\n${stdout}`);
  return tests.filter((match) => match[1] === "not ok").map((match) => match[2]!);
}

function withSource<T>(patient: string, file: string, from: string, to: string, use: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "matron-patient-"));
  try {
    cpSync(join(patients, patient), dir, { recursive: true });
    const source = readFileSync(join(dir, file), "utf8");
    assert.ok(source.includes(from));
    writeFileSync(join(dir, file), source.replace(from, to));
    return use(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("Tinsel is healthy", () => assert.deepEqual(failures(join(patients, "patient-tinsel")), []));

test("Pudding fails exactly one test, and rounding to the nearest penny cures it", () => {
  assert.deepEqual(failures(join(patients, "patient-pudding")), ["is rounded to the nearest penny"]);
  assert.deepEqual(withSource("patient-pudding", "src/vat.ts", "Math.floor", "Math.round", failures), []);
});

test("Sprout can't be cured: rounding either way fails one of two tests", () => {
  assert.deepEqual(failures(join(patients, "patient-sprout")), ["makes sure nobody goes short"]);
  for (const rounding of ["Math.ceil", "Math.round"]) {
    assert.deepEqual(withSource("patient-sprout", "src/sprouts.ts", "Math.floor", rounding, failures), [
      "never promises sprouts we don't have",
    ]);
  }
});

test("Mincepie fails exactly one test, and only one of the three treatments on the page cures it", () => {
  assert.deepEqual(failures(join(patients, "patient-mincepie")), ["is paid in full, to the penny"]);
  const after = TRIO.treatments.map(({ path, find, replace }) => withSource(TRIO.patient, path, find, replace, failures));
  assert.deepEqual(after.map(({ length }) => length), [1, 0, 2]);
});
