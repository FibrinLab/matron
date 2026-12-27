import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { rollsNeeded, tinselFor } from "../src/tinsel.ts";

describe("tinsel", () => {
  test("allows three metres for every metre of tree", () => {
    assert.equal(tinselFor(2), 6);
  });

  test("refuses a tree with no height", () => {
    assert.throws(() => tinselFor(0), RangeError);
  });

  test("buys a whole roll for the last bit", () => {
    assert.equal(rollsNeeded(6, 5), 2);
    assert.equal(rollsNeeded(5, 5), 1);
  });
});
