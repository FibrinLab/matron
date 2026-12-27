import assert from "node:assert/strict";
import { test } from "node:test";
import { dateIn } from "./clock.ts";

test("a round's date is the London date, not the UTC one", () => {
  assert.equal(dateIn("Europe/London", new Date("2026-12-29T03:00:00Z")), "2026-12-29");
  assert.equal(dateIn("Europe/London", new Date("2026-07-01T23:30:00Z")), "2026-07-02");
});
