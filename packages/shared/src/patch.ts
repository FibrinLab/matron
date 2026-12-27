// Builds the patched files from Claude's edits, and refuses unsafe ones (spec section 8).
import { createHash } from "node:crypto";
import { diffFile } from "./diff.ts";
import { type RepoFile, SYMLINK_MODE } from "./repo-file.ts";

export interface Edit {
  path: string;
  /** Must match the current file exactly once. */
  find: string;
  replace: string;
}

export interface NewFile {
  path: string;
  content: string;
}

export interface PatchedFile {
  path: string;
  /** The exact bytes that go to theatre and to GitHub. */
  content: string;
  mode: "100644" | "100755";
}

export interface Patch {
  files: PatchedFile[];
  diff: string;
  changedLines: number;
  hash: string;
}

export type PatchResult = { ok: true; patch: Patch } | { ok: false; reasons: string[] };

export const PATCH_LIMITS = { files: 5, changedLines: 150, fileBytes: 200_000 };

/** `failedHashes` are patches that already failed for this failure signature. */
export function buildPatch(
  source: RepoFile[],
  proposal: { edits: Edit[]; newFiles: NewFile[] },
  failedHashes: ReadonlySet<string> = new Set(),
): PatchResult {
  const reasons: string[] = [];
  const reject = (path: string, why: string) => reasons.push(`${JSON.stringify(path)}: ${why}`);
  const byPath = new Map(source.map((file) => [file.path, file]));
  const links = source.filter((file) => file.mode === SYMLINK_MODE).map((file) => file.path);
  const result = new Map<string, string>();

  const allowed = (path: string): boolean => {
    const why = unsafePath(path) ?? protectedPath(path);
    if (why) reject(path, why);
    else if (links.some((link) => path === link || path.startsWith(`${link}/`))) reject(path, "goes through a symlink");
    else return true;
    return false;
  };

  for (const { path, find, replace } of proposal.edits) {
    if (!allowed(path)) continue;
    const file = byPath.get(path);
    const current = result.get(path) ?? file?.content;
    if (!file || current === undefined) reject(path, "there is no such file to edit");
    else if (file.encoding !== "utf-8") reject(path, "is a binary file");
    else {
      const matches = find === "" ? 0 : countMatches(current, find);
      if (matches !== 1) reject(path, `the text to find matches ${matches} times, and must match exactly once`);
      else {
        const at = current.indexOf(find);
        result.set(path, current.slice(0, at) + replace + current.slice(at + find.length));
      }
    }
  }

  for (const { path, content } of proposal.newFiles) {
    if (!allowed(path)) continue;
    // Compared without case, because some disks treat the two names as one file.
    const lower = path.toLowerCase();
    const taken = [...byPath.keys(), ...result.keys()].map((each) => each.toLowerCase());
    if (taken.includes(lower)) reject(path, "already exists, so it can't be a new file");
    else if (taken.some((each) => each.startsWith(`${lower}/`) || lower.startsWith(`${each}/`))) {
      reject(path, "clashes with a file or folder of the same name");
    } else result.set(path, content);
  }

  const files: PatchedFile[] = [];
  const diffs: string[] = [];
  let changedLines = 0;
  for (const [path, content] of [...result].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const original = byPath.get(path);
    if (original?.content === content) continue;
    if (isBinary(content)) reject(path, "contains binary content");
    if (Buffer.byteLength(content) > PATCH_LIMITS.fileBytes) reject(path, "is larger than 200 KB");
    const diff = diffFile(path, original?.content ?? null, content);
    changedLines += diff.added + diff.removed;
    diffs.push(diff.text);
    files.push({ path, content, mode: original?.mode === "100755" ? "100755" : "100644" });
  }

  if (files.length === 0 && reasons.length === 0) reasons.push("the patch changes nothing");
  if (files.length > PATCH_LIMITS.files) reasons.push(`touches ${files.length} files, and the limit is ${PATCH_LIMITS.files}`);
  if (changedLines > PATCH_LIMITS.changedLines) {
    reasons.push(`changes ${changedLines} lines, and the limit is ${PATCH_LIMITS.changedLines}`);
  }
  const diff = diffs.join("");
  const hash = hashDiff(diff);
  if (failedHashes.has(hash)) reasons.push("is identical to a treatment that already failed for this problem");

  return reasons.length > 0 ? { ok: false, reasons } : { ok: true, patch: { files, diff, changedLines, hash } };
}

/** Why a path can't be written to at all, or null. Theatre checks this again for itself. */
export function unsafePath(path: string): string | null {
  if (path === "" || path.length > 500) return "is not a usable path";
  if (/[\\\u0000-\u001f\u007f]/.test(path)) return "contains a backslash or control character";
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) return "is an absolute path";
  const parts = path.split("/");
  if (parts.includes("..")) return "leaves the repo";
  if (parts.includes("") || parts.includes(".")) return "is not a plain path";
  const lower = parts.map((part) => part.toLowerCase());
  if (lower.includes("node_modules") || lower.includes(".git")) return "is inside node_modules or .git";
  return null;
}

const PROTECTED: [RegExp, string][] = [
  [/(^|\/)(tests?|__tests__|specs?|e2e|__mocks__|fixtures|__fixtures__)\//, "is a test file"],
  [/(^|\/)(test|test-[^/]*|[^/]*[._-](test|spec))\.[^/]+$/, "is a test file"],
  [/(^|\/)__snapshots__\/|\.snap(shot)?$/, "is a snapshot"],
  [/^\.github\//, "is CI configuration"],
  [/(^|\/)package\.json$/, "is package.json"],
  [/(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/, "is a lockfile"],
  [/(^|\/)\.npmrc$/, "is npm configuration"],
  [/(^|\/)\.env[^/]*$/, "is an environment file"],
  [/(^|\/)tsconfig[^/]*$/, "is TypeScript configuration"],
  [/(^|\/)(node\.config\.json|\.?(vitest|vite|jest|mocha|mocharc|ava|c8|nyc|playwright|cypress)(\.[^/]*)?)$/, "is test runner configuration"],
  [/(^|\/)\.git[^/]*$/, "is Git configuration"],
];

/** Why Matron isn't allowed to change this file, or null. */
export function protectedPath(path: string): string | null {
  return PROTECTED.find(([pattern]) => pattern.test(path.toLowerCase()))?.[1] ?? null;
}

function countMatches(text: string, find: string): number {
  let count = 0;
  for (let at = text.indexOf(find); at !== -1; at = text.indexOf(find, at + 1)) count++;
  return count;
}

/** NUL marks binary data. U+FFFD is what's left after decoding bytes that weren't text. */
export const isBinary = (content: string): boolean => /[\u0000\ufffd]/.test(content);

/** Hashes what changed and where, but not line numbers, so a repeat is caught after the file has moved on. */
function hashDiff(diff: string): string {
  const changes = diff.split("\n").filter((line) => /^[+-]/.test(line));
  return createHash("sha256").update(changes.join("\n")).digest("hex").slice(0, 16);
}
