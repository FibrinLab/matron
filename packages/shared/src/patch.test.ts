import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { diffFile } from "./diff.ts";
import { type Edit, type NewFile, buildPatch, protectedPath, unsafePath } from "./patch.ts";
import type { RepoFile } from "./repo-file.ts";

const text = (path: string, content: string): RepoFile => ({ path, mode: "100644", encoding: "utf-8", content });
const source: RepoFile[] = [
  text("src/vat.ts", "const rate = 0.2;\nexport const vat = (p: number) => Math.floor(p * rate);\n"),
  text("src/twice.ts", "one\none\n"),
  text("test/vat.test.ts", "expect(120)\n"),
  { ...text("run.sh", "echo hi\n"), mode: "100755" },
  { ...text("linked", "src"), mode: "120000" },
  { path: "logo.png", mode: "100644", encoding: "base64", content: "AAAA" },
];

const build = (edits: Edit[], newFiles: NewFile[] = [], failed?: Set<string>) => buildPatch(source, { edits, newFiles }, failed);
const fix: Edit = { path: "src/vat.ts", find: "Math.floor", replace: "Math.round" };

function rejected(result: ReturnType<typeof build>, why: RegExp): void {
  assert.ok(!result.ok, "expected the patch to be rejected");
  assert.match(result.reasons.join("\n"), why);
}

describe("building a patch", () => {
  test("applies an edit and shows the diff", () => {
    const result = build([fix]);
    assert.ok(result.ok);
    assert.equal(result.patch.changedLines, 2);
    assert.match(result.patch.files[0]!.content, /Math\.round/);
    assert.equal(
      result.patch.diff,
      [
        "--- a/src/vat.ts",
        "+++ b/src/vat.ts",
        "@@ -1,2 +1,2 @@",
        " const rate = 0.2;",
        "-export const vat = (p: number) => Math.floor(p * rate);",
        "+export const vat = (p: number) => Math.round(p * rate);",
        "",
      ].join("\n"),
    );
  });

  test("applies several edits to one file in order", () => {
    const result = build([fix, { path: "src/vat.ts", find: "Math.round", replace: "Math.ceil" }]);
    assert.ok(result.ok);
    assert.match(result.patch.files[0]!.content, /Math\.ceil/);
  });

  test("treats $ in a replacement as plain text", () => {
    const result = build([{ ...fix, replace: "$&$1" }]);
    assert.ok(result.ok);
    assert.ok(result.patch.files[0]!.content.includes("$&$1(p"));
  });

  test("adds a new file, and keeps an executable executable", () => {
    const result = build([{ path: "run.sh", find: "hi", replace: "ho" }], [{ path: "src/new.ts", content: "export {};\n" }]);
    assert.ok(result.ok);
    assert.deepEqual(result.patch.files.map((file) => [file.path, file.mode]), [
      ["run.sh", "100755"],
      ["src/new.ts", "100644"],
    ]);
  });
});

describe("rejecting a patch", () => {
  test("find must match exactly once", () => {
    rejected(build([{ ...fix, find: "nope" }]), /matches 0 times/);
    rejected(build([{ ...fix, find: "" }]), /matches 0 times/);
    rejected(build([{ path: "src/twice.ts", find: "one", replace: "two" }]), /matches 2 times/);
  });

  test("one bad edit rejects the whole patch", () => rejected(build([fix, { ...fix, path: "test/vat.test.ts" }]), /test file/));

  test("symlinks can't be edited or written through", () => {
    rejected(build([{ path: "linked", find: "src", replace: "/etc" }]), /symlink/);
    rejected(build([], [{ path: "linked/evil.ts", content: "x" }]), /symlink/);
  });

  test("missing and binary files can't be edited", () => {
    rejected(build([{ path: "src/none.ts", find: "a", replace: "b" }]), /no such file/);
    rejected(build([{ path: "logo.png", find: "A", replace: "B" }]), /binary/);
    rejected(build([], [{ path: "src/x.ts", content: "a\u0000b" }]), /binary/);
  });

  test("a new file can't replace an existing one, even by case or as a folder", () => {
    rejected(build([], [{ path: "src/VAT.ts", content: "x" }]), /already exists/);
    rejected(build([], [{ path: "src/vat.ts/x.ts", content: "x" }]), /clashes/);
    rejected(build([], [{ path: "src", content: "x" }]), /clashes/);
  });

  test("limits: 5 files, 150 lines, 200 KB", () => {
    const files = (count: number) => Array.from({ length: count }, (_, i) => ({ path: `src/n${i}.ts`, content: "x\n" }));
    assert.ok(build([], files(5)).ok);
    rejected(build([], files(6)), /touches 6 files/);
    assert.ok(build([], [{ path: "src/l.ts", content: "x\n".repeat(150) }]).ok);
    rejected(build([], [{ path: "src/l.ts", content: "x\n".repeat(151) }]), /changes 151 lines/);
    assert.ok(build([], [{ path: "src/b.ts", content: "x".repeat(200_000) }]).ok);
    rejected(build([], [{ path: "src/b.ts", content: "x".repeat(200_001) }]), /200 KB/);
  });

  test("a patch that changes nothing", () => {
    rejected(build([]), /changes nothing/);
    rejected(build([{ ...fix, replace: fix.find }]), /changes nothing/);
  });

  test("a patch that already failed, even if the file has moved on", () => {
    const first = build([fix]);
    assert.ok(first.ok);
    const failed = new Set([first.patch.hash]);
    rejected(build([fix], [], failed), /already failed/);
    const moved = source.map((file) => (file.path === "src/vat.ts" ? { ...file, content: `// new line\n${file.content}` } : file));
    rejected(buildPatch(moved, { edits: [fix], newFiles: [] }, failed), /already failed/);
    assert.ok(build([{ ...fix, replace: "Math.ceil" }], [], failed).ok);
  });
});

describe("paths", () => {
  for (const path of ["/etc/passwd", "C:/x", "../x", "src/../../x", "src//x", "./x", "a\\b", "a\nb", "", "node_modules/a/x.js", "src/.git/config", ".GIT/config"]) {
    test(`${JSON.stringify(path)} is unsafe`, () => assert.ok(unsafePath(path)));
  }
  const guarded = [
    "test/a.ts", "src/__tests__/a.ts", "Test/a.ts", "src/a.test.ts", "src/a.spec.js", "src/a_test.ts", "test-a.js", "test.ts",
    "src/__snapshots__/a", "a.snap", ".github/workflows/ci.yml", "package.json", "packages/a/package.json", "package-lock.json",
    "yarn.lock", ".npmrc", ".env", ".env.local", "tsconfig.json", "tsconfig.build.json", "vitest.config.ts", ".mocharc.json",
    "node.config.json", ".gitattributes",
  ];
  for (const path of guarded) test(`${path} is protected`, () => assert.ok(protectedPath(path)));
  for (const path of ["src/vat.ts", "src/contest.ts", "src/latest.ts", "README.md", "src/environment.ts", "lib/testing.ts", "src/special/a.ts"]) {
    test(`${path} is fair game`, () => assert.equal(unsafePath(path) ?? protectedPath(path), null));
  }
});

test("diffs are ones git can apply", () => {
  const numbers = Array.from({ length: 40 }, (_, i) => `line ${i}`);
  const cases: [string | null, string][] = [
    [numbers.join("\n"), numbers.map((line, i) => (i === 3 || i === 30 ? "changed" : line)).join("\n") + "\n"],
    [`${numbers.join("\n")}\n`, `${["first", ...numbers.filter((_, i) => i % 7 !== 0)].join("\n")}\n`],
    [null, "brand new\n"],
    ["only\n", ""],
  ];
  for (const [before, after] of cases) {
    const dir = mkdtempSync(join(tmpdir(), "matron-diff-"));
    try {
      mkdirSync(join(dir, "src"));
      if (before !== null) writeFileSync(join(dir, "src/x"), before);
      execFileSync("git", ["apply", "-"], { cwd: dir, input: diffFile("src/x", before, after).text });
      assert.equal(readFileSync(join(dir, "src/x"), "utf8"), after);
    } finally {
      rmSync(dir, { recursive: true });
    }
  }
});
