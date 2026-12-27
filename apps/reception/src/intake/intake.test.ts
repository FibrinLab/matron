import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { BoardSnapshot } from "@matron/shared";
import { countVisitor, readSnapshot, saveSnapshot, snapshotTag } from "../lib/store.ts";
import { createIntake } from "./server.ts";

const board: BoardSnapshot = {
  mode: "rehearsal", updatedAt: 1, round: null, theatre: { light: "VACANT", bed: null }, beds: [{ private: true, bed: 4, status: "stable" }], handover: null,
};
const dir = mkdtempSync(join(tmpdir(), "reception-"));
const server = createIntake(saveSnapshot);
let url = "";
before(async () => {
  process.env.RECEPTION_DATA = dir;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/board`;
});
after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
const post = (body: unknown, headers = {}) => fetch(url, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers });

test("only a valid board gets in, and never from the public internet", async () => {
  assert.equal(readSnapshot(), null);
  assert.equal((await post(board, { "x-sprite-public-internet": "1" })).status, 403);
  assert.equal((await post("nonsense")).status, 400);
  assert.equal((await post({ ...board, secret: "x" })).status, 400);
  const leaky = { ...board, beds: [{ ...board.beds[0], repo: "owner/secret-project" }] };
  assert.equal((await post(leaky)).status, 400);
  const link = { ...board, handover: { roundId: "x".repeat(300_000), entries: [] } };
  assert.equal((await post(link)).status, 400);
  assert.equal((await fetch(url)).status, 404);
  assert.equal(readSnapshot(), null);

  const empty = snapshotTag();
  assert.equal((await post(board)).status, 204);
  assert.deepEqual(readSnapshot(), board);
  assert.notEqual(snapshotTag(), empty);
});

test("visitors are counted, and no drafts are left lying about", () => {
  assert.deepEqual([countVisitor(), countVisitor()], [1, 2]);
  assert.deepEqual(readdirSync(dir).filter((name) => name.endsWith(".tmp")), []);
});
