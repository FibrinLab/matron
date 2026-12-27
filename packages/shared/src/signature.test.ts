import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { failureSignature, normaliseMessage } from "./signature.ts";

const sign = (message: string, id = "t.test.ts > rounds") => failureSignature([{ id, message }]);

describe("failure signature", () => {
  const same: [string, string, string][] = [
    ["paths", "boom at /home/a/repo/x.ts", "boom at /tmp/theatre/9/x.ts"],
    ["file URLs", "boom at file:///a/b/x.ts:3:1", "boom at file:///c/d/x.ts:9:4"],
    ["Windows paths", "boom at C:\\a\\x.ts:3", "boom at D:\\b\\x.ts:8"],
    ["line numbers", "src/x.ts:10:4 broke", "src/x.ts:99:1 broke"],
    ["written line numbers", "error on line 4", "error on line 40"],
    ["timestamps", "at 2026-12-27T03:00:00.123Z", "at 2026-12-28T04:10:00Z"],
    ["durations", "timed out after 512ms", "timed out after 1.3 s"],
    ["memory addresses", "object 0xdeadbeef", "object 0x1234"],
    ["colour codes", "\u001b[31mbad\u001b[39m", "bad"],
  ];
  for (const [name, a, b] of same) test(`ignores ${name}`, () => assert.equal(sign(a), sign(b)));

  test("keeps the values that describe the failure", () => {
    assert.notEqual(sign("119 !== 120"), sign("118 !== 120"));
    assert.equal(normaliseMessage("Expected values to be strictly equal:\n\n119 !== 120\n"), "Expected values to be strictly equal: 119 !== 120");
  });

  test("differs by test, and doesn't depend on order", () => {
    assert.notEqual(sign("x", "a"), sign("x", "b"));
    const a = { id: "a", message: "1" };
    const b = { id: "b", message: "2" };
    assert.equal(failureSignature([a, b]), failureSignature([b, a]));
  });
});
