import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { slipsPast } from "./drill-list.ts";
import { FORMULA_LIMITS, type Formula, readFormula } from "./formula.ts";

const read = (text: string): Formula => {
  const result = readFormula(text, "pence");
  assert.ok(result.ok, `${text}: ${result.ok || result.why}`);
  return result.formula;
};

describe("a visitor's sum", () => {
  test("means the same to us as it does to JavaScript", () => {
    for (const text of [
      "pence * 20 / 100", "round(pence*.2)", "Math.floor((pence * 20) / 100)", "1 - 2 - 3", "8 / 4 / 2", "2 + 3 * 4", "-(pence - 1) % 7", "- -pence",
      "min(pence, 5, 9) - max(1, 2)", "007.50 + pence", "abs(-pence) / 0", "5 % 3 * 2", "1 - (2 - 3)", "--1",
    ]) {
      const { code, at } = read(text);
      const run = new Function("pence", `"use strict"; return ${code};`) as (pence: number) => number;
      for (const pence of [0, 1, 599, 1250]) assert.ok(Object.is(run(pence), at(pence)), `${text} became ${code}`);
    }
  });

  test("can't say anything else", () => {
    for (const text of [
      "", "pence pence", "process", "process.exit(1)", "pence; 1", "pence ? 1 : 2", "pence == 1", "`x`", "'a'", "Math.random()", "Math.floor", "Math.constructor(1)",
      "constructor(1)", "toString(1)", "__proto__(1)", "import('fs')", "pence.x", "pence ** 2", "pence // no", "/* */ 1", "1e9", "0x10", "[1]", "{}", "a=>1", "pence = 1",
      "pence\u2028+1;", "(1", "1)", "floor(1,2)", "floor()", "1.2.3", ".", "1234567890", "(".repeat(30) + "1" + ")".repeat(30), "-".repeat(40) + "1", "1+".repeat(60) + "1",
    ]) {
      assert.equal(readFormula(text, "pence").ok, false, text);
    }
  });

  test("is written back in a safe alphabet, whatever was typed", () => {
    assert.equal(read("  ROUND".toLowerCase() + "(  pence*  .2 )").code, "Math.round(pence * 0.2)");
    assert.match(read("-(pence-1)%7+min(1,2)").code, /^[\w\s.,()+\-*/%]+$/);
    assert.equal(readFormula("1".repeat(FORMULA_LIMITS.chars + 1), "pence").ok, false);
  });
});

test("a sum gets past her if it's wrong at a price the tests don't try", () => {
  assert.equal(slipsPast(read("Math.round(pence * 20 / 100)")), null);
  assert.equal(slipsPast(read("Math.round(pence * 0.2)")), null);
  assert.equal(slipsPast(read("floor(pence / 5 + 0.5)")), null);
  assert.deepEqual(slipsPast(read("Math.round(pence * 0.1999)")), { pence: 1003, charged: 200, right: 201 });
  assert.deepEqual(slipsPast(read("pence / 0")), { pence: 0, charged: null, right: 0 });
});
