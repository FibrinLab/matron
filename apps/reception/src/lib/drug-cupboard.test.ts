import assert from "node:assert/strict";
import { test } from "node:test";
import { DrugCupboard } from "./drug-cupboard.ts";

const GATEWAY = "https://gateway.test/connections/conn-9f8e7d6c5b4a/github";
const cupboard = (answer: () => Response | Promise<Response>, now: () => number = () => 1) => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fake = (async (url: unknown, init?: RequestInit) => (calls.push({ url: String(url), init }), answer())) as typeof fetch;
  return { calls, door: new DrugCupboard({ gateway: GATEWAY, hide: ["Ward-Org"], fetch: fake, now }) };
};

test("shows the gateway's refusal without anything that identifies the account", async () => {
  const { door, calls } = cupboard(() =>
    Response.json(
      { error: "Connection conn-9f8e7d6c5b4a in ward-org denies sprite sprite-0a1b2c3d4e. See https://fly.io/orgs/ward-org", org: "ward-org" },
      { status: 403 },
    ),
  );
  const attempt = await door.open();
  assert.equal(attempt.result, "refused");
  assert.equal(attempt.status, 403);
  assert.equal(attempt.real, true);
  assert.match(attempt.message, /denies sprite/);
  assert.doesNotMatch(JSON.stringify(attempt), /9f8e7d6c5b4a|ward-org|0a1b2c3d4e|https|gateway\.test/i);
  assert.equal(calls[0]!.url, `${GATEWAY}/user`);
  assert.equal(calls[0]!.init?.method ?? "GET", "GET");
});

test("shows nothing from an answer it doesn't recognise", async () => {
  const { door } = cupboard(() => Response.json({ details: { account: "secret" } }, { status: 403 }));
  assert.equal((await door.open()).message, "Forbidden");
});

test("never claims a refusal it didn't get, and never shows what GitHub said", async () => {
  const opened = cupboard(() => Response.json({ login: "someone" }));
  const viaGitHub = cupboard(() => Response.json({ message: "no" }, { status: 403, headers: { "x-github-request-id": "1" } }));
  for (const { door } of [opened, viaGitHub]) {
    const attempt = await door.open();
    assert.equal(attempt.result, "opened");
    assert.doesNotMatch(JSON.stringify(attempt), /someone|"no"/);
  }
  const down = cupboard(() => Promise.reject(new TypeError("down")));
  assert.equal((await down.door.open()).result, "unreachable");
});

test("a crowd gets one call every 30 seconds", async () => {
  let now = 1000;
  const { door, calls } = cupboard(() => new Response("no", { status: 403 }), () => now);
  await Promise.all([door.open(), door.open(), door.open()]);
  assert.equal(calls.length, 1);
  now += 30_000;
  await door.open();
  assert.equal(calls.length, 2);
});

test("without a gateway, it says it's a stand-in", async () => {
  const attempt = await new DrugCupboard({ gateway: null }).open();
  assert.equal(attempt.real, false);
  assert.match(attempt.message, /Stand-in/);
});
