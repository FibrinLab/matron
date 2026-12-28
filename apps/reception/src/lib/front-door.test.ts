import assert from "node:assert/strict";
import { test } from "node:test";
import { admit, hashPass } from "./front-door.ts";

const passHash = hashPass("knit one");

test("a ward with no front door on Cloudflare lets everyone in", () => {
  assert.equal(admit({ passHash: undefined, pass: null, path: "/api/visit" }), "in");
});

test("only the right pass gets in", () => {
  assert.equal(admit({ passHash, pass: "knit one", path: "/api/drill" }), "in");
  for (const pass of [null, "", "purl two", passHash]) assert.equal(admit({ passHash, pass, path: "/api/drill" }), "away");
});

test("a visitor who came to the wrong address is shown to the right one", () => {
  assert.equal(admit({ passHash, pass: null, path: "/" }), "front");
  assert.equal(admit({ passHash, pass: null, path: "/docs" }), "front");
});

test("a broken setting keeps everyone out", () => {
  assert.equal(admit({ passHash: "oops", pass: "oops", path: "/api/board" }), "away");
});
