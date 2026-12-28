import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { splitBill } from "../src/bill.ts";

const sum = (shares: number[]) => shares.reduce((total, share) => total + share, 0);

describe("bill", () => {
  test("is shared equally when it divides", () => {
    assert.deepEqual(splitBill(1000, 4), [250, 250, 250, 250]);
  });

  test("is paid in full, to the penny", () => {
    assert.equal(sum(splitBill(1000, 3)), 1000);
    assert.equal(sum(splitBill(2000, 7)), 2000);
  });

  test("costs nothing when nothing was ordered", () => {
    assert.deepEqual(splitBill(0, 2), [0, 0]);
  });
});
