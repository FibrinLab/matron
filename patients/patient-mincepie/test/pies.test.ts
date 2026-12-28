import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { piesForFatherChristmas, piesPerPlate } from "../src/pies.ts";

describe("pies", () => {
  test("every plate gets the same", () => {
    assert.deepEqual(piesPerPlate(14, 4), [3, 3, 3, 3]);
  });

  test("the odd ones are left out for Father Christmas", () => {
    assert.equal(piesForFatherChristmas(14, 4), 2);
  });

  test("he gets none when they share out exactly", () => {
    assert.equal(piesForFatherChristmas(12, 4), 0);
  });
});
