import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type ApiOptions, Desk, FRESH, answer } from "./api.ts";
import type { Shelf } from "./copy.ts";
import { visitorFrom } from "./reception.ts";

const RECEPTION = { RECEPTION_URL: "https://reception.example", FRONT_DOOR_PASS: "knit one" };
const board = (updatedAt: number, status = "finished") => ({ updatedAt, round: { status } }) as never;
const report = (over = {}) => ({ place: "sprites", busy: false, refusal: null, drill: null, tally: { drills: 3, worse: 2, putBack: 2, failed: 0 }, ...over });

function shelf(): Shelf {
  const kept = new Map<string, unknown>();
  return { get: (key) => kept.get(key), put: (key, value) => void kept.set(key, value) };
}

/** A front door with a pretend Reception behind it. */
function open(reply: (path: string, init: RequestInit) => Response | Promise<Response>, allowed = true) {
  const calls: { path: string; init: RequestInit }[] = [];
  let now = 1_000_000;
  const fetcher = (async (url: string, init: RequestInit) => {
    const { pathname: path } = new URL(url);
    calls.push({ path, init });
    return reply(path, init);
  }) as unknown as typeof fetch;
  const kept = shelf();
  const desk = new Desk(kept, RECEPTION, { fetch: fetcher, now: () => now, patienceMs: 20 });
  const limit = { limit: async () => ({ success: allowed }) };
  const options = { ...RECEPTION, desk, asking: limit, looking: limit, fetch: fetcher } as unknown as ApiOptions;
  const get = (path: string, headers = {}) => answer(new Request(`https://front.example${path}`, { headers }), options);
  const post = (path: string, body: unknown, headers = {}) => {
    const text = JSON.stringify(body);
    const own = { "content-type": "application/json", "content-length": String(text.length), "cf-connecting-ip": "203.0.113.9", ...headers };
    return answer(new Request(`https://front.example${path}`, { method: "POST", headers: own, body: text }), options);
  };
  return { calls, kept, desk, get, post, wait: (ms: number) => (now += ms) };
}

describe("visitors' errands", () => {
  test("carry the pass and the address Cloudflare saw, whatever the visitor claims", async () => {
    const { calls, post } = open(() => Response.json({ text: "No.", stock: true, over: false }, { headers: { "set-cookie": "visitor=1" } }));
    const response = await post("/api/visit", { message: "hello", fresh: true }, { "x-visitor": "someone else", "x-front-door": "guess", cookie: "a=b" });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.deepEqual(calls[0]!.init.headers, { "x-front-door": "knit one", "content-type": "application/json", "x-visitor": "203.0.113.9" });
  });

  test("that aren't on the list never reach Reception", async () => {
    const { calls, get, post } = open(() => Response.json({}));
    for (const path of ["/api/board/../visit", "/api/round", "/api/toString", "/api/constructor", "/board"]) assert.notEqual((await get(path)).status, 200, path);
    assert.equal((await post("/api/round", {})).status, 404);
    assert.equal((await post("/api/constructor", {})).status, 404);
    assert.equal((await post("/api/drill", { treatment: "x".repeat(300) })).status, 400);
    assert.equal((await post("/api/drill", {}, { "sec-fetch-site": "cross-site" })).status, 400);
    assert.equal((await post("/api/drill", {}, { "content-type": "text/plain" })).status, 400);
    assert.equal(calls.length, 0);
  });

  test("stop at the limit without waking anybody", async () => {
    const { calls, get, post } = open(() => Response.json({}), false);
    assert.equal((await post("/api/drill", { treatment: "round-up" })).status, 429);
    assert.equal((await get("/api/board")).status, 429);
    assert.equal(calls.length, 0);
  });

  test("don't show a sign-in page or an error from the other side", async () => {
    for (const reply of [new Response("<html>Sign in", { headers: { "content-type": "text/html" } }), Response.json({ stack: "secret" }, { status: 500 })]) {
      const response = await open(() => reply).post("/api/visit", { message: "hello", fresh: true });
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), { error: "Reception isn't answering" });
    }
  });
});

describe("the copy at the desk", () => {
  test("a crowd looking at the page asks Reception once", async () => {
    const { calls, get } = open(() => Response.json(null));
    await Promise.all(Array.from({ length: 50 }, () => get("/api/board")));
    await get("/api/board");
    assert.equal(calls.length, 1);
  });

  test("an unchanged board costs nothing to send", async () => {
    const { get } = open(() => Response.json(null));
    const etag = (await get("/api/board")).headers.get("etag")!;
    assert.equal((await get("/api/board", { "if-none-match": etag })).status, 304);
  });

  test("the last board stays up when Reception doesn't answer", async () => {
    const { kept, desk, calls, wait } = open(() => Promise.reject(new Error("asleep")));
    kept.put("board", { value: board(5), at: 0 });
    wait(FRESH.quietMs);
    assert.deepEqual(await desk.board(), board(5));
    assert.deepEqual(await desk.board(), board(5));
    assert.equal(calls.length, 1); // It isn't asked again straight away.
  });

  test("nobody waits long for a Sprite to wake when there's an older board", async () => {
    const { kept, desk } = open(() => new Promise(() => {}));
    kept.put("board", { value: board(5), at: 0 });
    assert.deepEqual(await desk.board(), board(5));
  });

  test("is refreshed quickly during a round, and rarely otherwise", async () => {
    const { kept, desk, calls } = open(() => Promise.reject(new Error("no")));
    kept.put("board", { value: board(5), at: 1_000_000 - FRESH.roundMs });
    await desk.board();
    assert.equal(calls.length, 0);
    kept.put("board", { value: board(5, "running"), at: 1_000_000 - FRESH.roundMs });
    await desk.board();
    assert.equal(calls.length, 1);
  });
});

describe("drills", () => {
  test("a new drill is what everyone sees next, without its visitor's refusal", async () => {
    const { calls, get, post } = open(() => Response.json({ state: "open", report: report({ refusal: "limit" }) }));
    const mine = (await (await post("/api/drill", { treatment: "round-up" })).json()) as { report: { refusal: string } };
    assert.equal(mine.report.refusal, "limit");
    const theirs = (await (await get("/api/drill")).json()) as { report: { refusal: null } };
    assert.equal(theirs.report.refusal, null);
    assert.equal(calls.length, 1);
  });

  test("news that set off before a drill started can't hide the drill", async () => {
    let arrive!: (response: Response) => void;
    const { desk, wait } = open(() => new Promise((resolve) => (arrive = resolve)));
    const looking = desk.drill();
    wait(1);
    desk.drillStarted({ state: "open", report: report({ busy: true }) as never });
    arrive(Response.json({ state: "open", report: report() }));
    assert.equal((await looking).report?.busy, true);
  });
});

test("an IPv6 visitor is their whole network, and can't move next door", () => {
  assert.equal(visitorFrom("2001:db8:1:2:aaaa::1"), "2001:db8:1:2::/64");
  assert.equal(visitorFrom("2001:0db8:0001:0002:bbbb:0:0:9"), "2001:db8:1:2::/64");
  assert.equal(visitorFrom("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(visitorFrom("203.0.113.9"), "203.0.113.9");
  assert.equal(visitorFrom(null), "unknown");
});

test("three theatres go through the same doors as a drill", async () => {
  const report = { place: "sprites", busy: true, refusal: null, trio: null };
  const { get, post } = open(() => Response.json({ state: "open", report }));
  assert.equal((await post("/api/theatres", { open: "x".repeat(200) })).status, 400);
  assert.equal((await post("/api/theatres", { open: true })).status, 200);
  assert.deepEqual(await (await get("/api/theatres")).json(), { state: "open", report });
});
