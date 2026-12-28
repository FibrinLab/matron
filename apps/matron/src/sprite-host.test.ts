import assert from "node:assert/strict";
import { test } from "node:test";
import { SpriteTheatreHost } from "./sprite-host.ts";

const recorder = (fail?: Error, answers: { status: number; text: string }[] = []) => {
  const calls: string[] = [];
  const run = async (command: string, args: string[]) => {
    calls.push([command, ...args].join(" "));
    if (fail) throw fail;
  };
  const ask = async (path: string, body: object) => {
    calls.push(`${path} ${JSON.stringify(body)}`);
    return answers.shift() ?? { status: 200, text: "{}" };
  };
  return { calls, host: new SpriteTheatreHost("theatre-1", "clean-abc", run, ask, 1) };
};

test("clean means the checkpoint taken at deploy time", async () => {
  const { host, calls } = recorder();
  await host.restore("clean");
  assert.deepEqual(calls, ["sprite-env sprite restore theatre-1 clean-abc"]);
  assert.equal(host.url(), "http://theatre--theatre-1.sprite.internal");
});

test("every checkpoint gets a new ID, and a restore uses the latest", async () => {
  const { host, calls } = recorder();
  await host.checkpoint("baseline");
  await host.checkpoint("baseline");
  await host.restore("baseline");
  const ids = calls.map((call) => call.split(" ").at(-1)!);
  assert.match(ids[0]!, /^baseline-[\w-]+$/);
  assert.notEqual(ids[0], ids[1]);
  assert.equal(ids[2], ids[1]);
});

test("a refusal says what the platform said, and a failed checkpoint isn't remembered", async () => {
  const { host } = recorder(Object.assign(new Error("exit 1"), { stderr: "403 forbidden\n" }));
  await assert.rejects(host.checkpoint("baseline"), /wouldn't checkpoint theatre-1: 403 forbidden/);
  await assert.rejects(host.restore("baseline"), /no checkpoint called baseline/);
});

test("copies are made from the latest checkpoint, and only copies are destroyed", async () => {
  const { calls, host } = recorder();
  await host.checkpoint("baseline");
  const id = calls[0]!.split(" ").at(-1)!;
  const copy = await host.fork("baseline", "theatre-1-a-123");
  assert.equal(calls[1], `/v1/sprites/theatre-1/control/fork {"id":"${id}","new_sprite_name":"theatre-1-a-123"}`);
  assert.equal(copy.url(), "http://theatre--theatre-1-a-123.sprite.internal");
  await host.discard("theatre-1-a-123");
  for (const name of ["theatre-1", "matron", "reception"]) await assert.rejects(host.discard(name), /isn't a copy/);
  assert.equal(calls.length, 3);
});

test("a copy that has already gone counts as destroyed", async () => {
  await recorder(new Error("404 sprite not found")).host.discard("theatre-1-a-1");
  await assert.rejects(recorder(new Error("403 forbidden")).host.discard("theatre-1-a-1"), /403/);
});

test("a busy platform is asked again for a copy, and a refusal isn't", async () => {
  const busy = { status: 409, text: "fork_source_busy" };
  const patient = recorder(undefined, [busy, { status: 503, text: "storage_busy" }]);
  await patient.host.fork("clean", "theatre-1-a-1");
  assert.equal(patient.calls.length, 3);
  const refused = recorder(undefined, [{ status: 403, text: "forbidden" }]);
  await assert.rejects(refused.host.fork("clean", "theatre-1-a-1"), /wouldn't copy theatre-1: 403 forbidden/);
  assert.equal(refused.calls.length, 1);
  await assert.rejects(recorder(undefined, Array(9).fill(busy)).host.fork("clean", "theatre-1-a-1"), /409/);
});
