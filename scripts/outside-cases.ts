// Finds real past bugs in other people's public repos, for `node matron.mjs trial outside`.
//
//   node scripts/outside-cases.ts <list of owner/repo, one a line> <folder of clones> <folder for cases>
//
// The rule is fixed here before any treatment is tried, so nobody can pick the cases that suit Matron:
// - a commit since SINCE whose message says it fixes something, and which changes tests and source but no package files
// - the source from just before it, with the tests from it
// - in theatre, at least one test fails twice, at least MIN_PASSING pass twice, and none change their minds
// - the project's own fix gets the verdict "better", and is a change Matron would be allowed to make
// The newest MAX_PER_REPO of each repo are kept. Everything looked at is written to `looked-at.jsonl`, kept or not.
import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PatchedFile, type RepoFile, SOURCE_LIMITS, isBinary, judge, protectedPath, readBaseline } from "@matron/shared";
import { LocalTheatreHost, TheatreClient } from "@matron/theatre";
import { unfitForTheatre } from "../apps/matron/src/eligibility.ts";

const SINCE = "2025-01-01";
const MAX_PER_REPO = 2;
/** How many commits to try before giving a repo up. Each try means installing its packages. */
const MAX_TRIES = 6;
const MIN_PASSING = 5;
const TEST_MS = 60_000;
const FIX_MESSAGE = /\b(fix(e[sd])?|bug|regression)\b/i;
const NOT_CODE = /^(chore|docs?|ci|build|style|test|tests|release)\b|\b(typo|lint|readme|changelog|flaky)\b/i;

const [list, clones, out] = process.argv.slice(2);
if (!list || !clones || !out) throw new Error("Usage: node scripts/outside-cases.ts <list> <clones> <cases>");
mkdirSync(out, { recursive: true });

const isTest = (path: string) => /test|snapshot/.test(protectedPath(path) ?? "") && !/configuration/.test(protectedPath(path) ?? "");
const git = (repo: string, ...args: string[]) => execFileSync("git", ["-C", repo, ...args], { maxBuffer: 64_000_000, stdio: ["ignore", "pipe", "ignore"] });
const lines = (text: Buffer) => text.toString("utf8").split("\n").filter(Boolean);

/** One commit's files, as GitHub would hand them to Matron. */
function readTree(repo: string, commit: string): RepoFile[] | null {
  const entries = git(repo, "ls-tree", "-r", "-l", "-z", commit).toString("utf8").split("\0").filter(Boolean);
  if (entries.length > SOURCE_LIMITS.files) return null;
  const files: RepoFile[] = [];
  let bytes = 0;
  for (const entry of entries) {
    const [, mode, type, sha, size, path] = /^(\d+) (\w+) (\w+) +(\S+)\t([\s\S]+)$/.exec(entry)!;
    if (type !== "blob") return null;
    bytes += Number(size);
    if (bytes > SOURCE_LIMITS.bytes) return null;
    const content = git(repo, "cat-file", "blob", sha!);
    const text = content.toString("utf8");
    files.push({ path: path!, mode: mode as RepoFile["mode"], ...(isBinary(text) ? { encoding: "base64", content: content.toString("base64") } : { encoding: "utf-8", content: text }) });
  }
  return files;
}

const dir = mkdtempSync(join(tmpdir(), "outside-"));
// The sandbox user has to be able to reach the folder.
chmodSync(dir, 0o755);
const sandboxed = process.env.THEATRE_SANDBOX_USER ? { THEATRE_SANDBOX_USER: process.env.THEATRE_SANDBOX_USER } : null;
if (!sandboxed) throw new Error("This runs strangers' code. Set THEATRE_SANDBOX_USER, as theatre does on a Sprite");
const host = new LocalTheatreHost("theatre-cases", dir, sandboxed);
await host.open();
const theatre = new TheatreClient(host, 100);

async function examine(repo: string, folder: string, commit: string): Promise<string> {
  const changed = lines(git(folder, "diff-tree", "--no-commit-id", "--name-only", "-r", commit));
  const code = changed.filter((path) => !isTest(path) && /\.[cm]?[jt]sx?$/.test(path));
  if (!changed.some(isTest) || code.length === 0) return "doesn't change both tests and source";
  if (code.some((path) => protectedPath(path))) return "changes files Matron may not";
  if (changed.some((path) => /(^|\/)(package|package-lock)\.json$/.test(path))) return "changes package files";
  const [before, after] = [readTree(folder, `${commit}^`), readTree(folder, commit)];
  if (!before || !after) return "is too big, or has submodules";
  const packageJson = before.find(({ path }) => path === "package.json")?.content;
  const unfit = unfitForTheatre(packageJson, before.some(({ path }) => path === "package-lock.json"));
  if (unfit) return unfit;

  const source = [...before.filter(({ path }) => !isTest(path)), ...after.filter(({ path }) => isTest(path))].sort((a, b) => (a.path < b.path ? -1 : 1));
  const old = new Map(before.map((file) => [file.path, file.content]));
  const fix = after.filter(({ path, content }) => code.includes(path) && old.get(path) !== content);
  if (fix.length === 0) return "only deletes source";
  await host.restore("clean");
  await theatre.admit({ id: commit.slice(0, 12), repo, commit, files: source });
  const [first, second] = await theatre.run({ kind: "baseline", testTimeoutMs: TEST_MS }, 5 * 60_000);
  if (!first?.ran || !second?.ran) return "its tests don't run in theatre";
  const baseline = readBaseline(first, second);
  if (baseline.flaky.length > 0) return "has tests that change their minds";
  if (baseline.targets.length === 0) return "nothing fails in theatre";
  if (baseline.passing.length < MIN_PASSING) return "too few tests pass";
  const files = fix.map(({ path, content, mode }): PatchedFile => ({ path, content, mode: mode === "100755" ? mode : "100644" }));
  const [fixed] = await theatre.run({ kind: "treat", files, testTimeoutMs: TEST_MS }, 2 * TEST_MS);
  const { verdict } = judge(baseline, fixed!);
  if (verdict !== "better") return `its own fix is ${verdict} in theatre`;

  const name = `${repo.replace("/", "--")}--${commit.slice(0, 7)}`;
  const [date, subject] = lines(git(folder, "show", "-s", "--format=%cI%n%s", commit));
  const about = { repo, commit, date, subject, failing: baseline.targets.length, passing: baseline.passing.length, suiteMs: first.durationMs, fixedFiles: fix.map(({ path }) => path) };
  writeFileSync(join(out!, `${name}.json`), JSON.stringify({ ...about, source }));
  return "kept";
}

try {
  for (const repo of lines(readFileSync(list))) {
    const folder = join(clones, repo.replace("/", "--"));
    const note = (commit: string | null, result: string) => {
      appendFileSync(join(out, "looked-at.jsonl"), `${JSON.stringify({ repo, commit, result })}\n`);
      console.log(`${repo} ${commit?.slice(0, 7) ?? ""} ${result}`);
    };
    if (!existsSync(folder)) {
      note(null, "couldn't be cloned");
      continue;
    }
    const commits = lines(git(folder, "log", "--no-merges", `--since=${SINCE}`, "--format=%H %s"))
      .filter((line) => FIX_MESSAGE.test(line.slice(41)) && !NOT_CODE.test(line.slice(41)))
      .map((line) => line.slice(0, 40));
    let kept = 0;
    let tries = 0;
    for (const commit of commits) {
      if (kept >= MAX_PER_REPO || tries >= MAX_TRIES) break;
      const started = Date.now();
      const result = await examine(repo, folder, commit).catch((error) => `couldn't be tried: ${(error as Error).message.split("\n")[0]}`);
      note(commit, result);
      if (Date.now() - started > 1500) tries++;
      if (result === "kept") kept++;
    }
    if (commits.length === 0) note(null, "has no fixes since then");
  }
} finally {
  await host.kill();
}
