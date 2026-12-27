import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { ClaudePlanner } from "./claude-planner.ts";
import { readFolder } from "./local/fake-github.ts";
import { type CaseNotes, importedBy, withoutPasses, writePlanRequest } from "./planning.ts";

const sprout = readFolder(join(fileURLToPath(new URL("../../../patients", import.meta.url)), "patient-sprout"));
const notes: CaseNotes = {
  repo: "ward/sprout",
  source: sprout,
  failures: [{ id: "test/kitchen.test.ts > kitchen > makes sure nobody goes short", status: "failed", message: "3 !== 4" }],
  passingCount: 3,
  logTail: "▶ shopping\n  ✔ never promises sprouts we don't have (1ms)\n▶ kitchen\n  ✖ makes sure nobody goes short\n3 !== 4",
  history: [],
  previous: null,
};
const broken = { id: "test/shopping.test.ts > shopping > never promises sprouts we don't have", status: "failed" as const, message: "4 !== 3" };

describe("what Claude is told", () => {
  test("attempt 1 has the failure and its source, and no sign of what the passing tests say", () => {
    const { prompt } = writePlanRequest(notes, 1);
    assert.match(prompt, /3 !== 4/);
    assert.match(prompt, /sproutsPerPlate\(7, 2\), 4/);
    assert.match(prompt, /Math\.floor/);
    assert.match(prompt, /There are 3 other tests that currently pass\. You have not been shown them/);
    assert.doesNotMatch(prompt, /never promises|sproutsPerPlate\(7, 2\), 3|▶ shopping/);
  });

  test("attempt 2 has the failed patch, the verdict and the source of the test it broke", () => {
    const { prompt } = writePlanRequest({ ...notes, previous: { patch: "+Math.ceil", verdict: "worse", rejected: null, broken: [broken] } }, 2);
    assert.match(prompt, /\+Math\.ceil/);
    assert.match(prompt, /made things worse/);
    assert.match(prompt, /sproutsPerPlate\(7, 2\), 3/);
  });

  test("a rejected patch is explained", () => {
    const { prompt } = writePlanRequest({ ...notes, previous: { patch: null, verdict: null, rejected: "is a test file", broken: [] } }, 2);
    assert.match(prompt, /never applied, because: is a test file/);
  });

  test("earlier admissions are marked as worked or failed", () => {
    const { prompt } = writePlanRequest({ ...notes, history: [{ patch: "one\n", worked: false }, { patch: "two\n", worked: true }] }, 1);
    assert.match(prompt, /result="failed">\none/);
    assert.match(prompt, /result="worked">\ntwo/);
  });

  test("imports are followed, in any extension style, without going in circles", () => {
    const files: Record<string, string> = {
      "test/a.test.ts": `import { x } from "../src/x.js"; import fs from "node:fs";`,
      "src/x.ts": `export * from "./lib"; import "./x.ts"; const y = await import('./y.ts');`,
      "src/lib/index.ts": `import "../x.ts"; import "./gone.ts";`,
      "src/y.ts": "",
    };
    assert.deepEqual(importedBy(["test/a.test.ts"], (path) => files[path] ?? null), ["src/x.ts", "src/lib/index.ts", "src/y.ts"]);
  });

  test("imports stop at 12 files and 60 KB", () => {
    const many = (size: number) => (path: string) =>
      path === "t.ts" ? Array.from({ length: 20 }, (_, i) => `import "./f${i}.ts";`).join("\n") : /^f\d+\.ts$/.test(path) ? "x".repeat(size) : null;
    assert.equal(importedBy(["t.ts"], many(1)).length, 12);
    assert.equal(importedBy(["t.ts"], many(20_000)).length, 3);
  });

  test("passing lines are removed even in colour", () => {
    assert.equal(withoutPasses("\u001b[32m✔ fine\u001b[39m\n✖ bad"), "✖ bad");
  });
});

describe("what comes back from Claude", () => {
  const good = {
    decision: "treat", diagnosis: "x".repeat(700), edits: [{ path: "a", find: "b", replace: "c" }], newFiles: [], prTitle: "t", prSummary: "s",
  };
  let sent: any;
  const planner = (text: string, stopReason = "end_turn", status = 200) =>
    new ClaudePlanner(
      new Anthropic({
        apiKey: "placeholder",
        baseURL: "https://gateway.test",
        maxRetries: 0,
        fetch: async (_, init) => {
          sent = JSON.parse(String(init?.body));
          if (status !== 200) return Response.json({ type: "error", error: { type: "api_error", message: "no" } }, { status });
          const events = [
            { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } } },
            { type: "content_block_start", index: 0, content_block: { type: "text", text: "", citations: null } },
            { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
            { type: "content_block_stop", index: 0 },
            { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20 } },
            { type: "message_stop" },
          ];
          const body = events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join("");
          return new Response(body, { headers: { "content-type": "text/event-stream" } });
        },
      }),
      "claude-sonnet-5-6",
    );
  const ask = (text: string, stopReason?: string, status?: number) => planner(text, stopReason, status).plan(writePlanRequest(notes, 1));

  test("a good plan is read, its diagnosis is cut to length and its tokens are counted", async () => {
    const plan = await ask(JSON.stringify(good));
    assert.ok(plan.decision === "treat");
    assert.equal(plan.diagnosis.length, 600);
    assert.deepEqual(plan.edits, good.edits);
    assert.equal(plan.tokens, 120);
    assert.deepEqual([sent.model, sent.max_tokens, sent.output_config.effort, sent.stream], ["claude-sonnet-5-6", 16_000, "medium", true]);
  });

  test("a referral carries no edits", async () => {
    const plan = await ask(JSON.stringify({ ...good, decision: "refer" }));
    assert.equal(plan.decision, "refer");
    assert.ok(!("edits" in plan));
  });

  for (const reason of ["refusal", "max_tokens", "schema_enforcement_failed"]) {
    test(`stopping for ${reason} is no plan, even if the text looks fine`, async () => {
      assert.equal((await ask(JSON.stringify(good), reason)).decision, "none");
    });
  }

  test("bad output is no plan", async () => {
    assert.equal((await ask("not json")).decision, "none");
    assert.equal((await ask(JSON.stringify({ decision: "treat" }))).decision, "none");
  });

  test("an API error is thrown", () => assert.rejects(ask("", "end_turn", 500), Anthropic.APIError));
});
