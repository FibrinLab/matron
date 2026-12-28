import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { splitBill } from "../src/bill.ts";

describe("manners", () => {
  test("nobody pays over a penny more than anybody else", () => {
    const shares = splitBill(2000, 7);
    assert.ok(Math.max(...shares) - Math.min(...shares) <= 1, `${shares}`);
  });

  test("everybody pays in whole pence", () => {
    assert.ok(splitBill(1000, 3).every(Number.isInteger));
  });

  test("every guest gets a share", () => {
    assert.equal(splitBill(5, 8).length, 8);
  });

  test("a party with no guests isn't a party", () => {
    assert.throws(() => splitBill(1000, 0), RangeError);
  });
});
