import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { type PatchedFile, type RepoFile, SOURCE_LIMITS, SYMLINK_MODE, unsafePath } from "@matron/shared";

export class BadRequest extends Error {}

/** Writes a patient's source into an empty workspace. */
export function writeSource(workspace: string, files: RepoFile[]): void {
  const contents = files.map((file) => ({ file, bytes: Buffer.from(file.content, file.encoding === "base64" ? "base64" : "utf8") }));
  if (contents.reduce((sum, { bytes }) => sum + bytes.length, 0) > SOURCE_LIMITS.bytes) throw new BadRequest("The source is over 5 MB");
  for (const { file } of contents) checkPath(file.path);

  mkdirSync(workspace, { recursive: true });
  // Links go last, so no file is ever written through one.
  for (const { file, bytes } of contents.filter(({ file }) => file.mode !== SYMLINK_MODE)) {
    writeFile(workspace, file.path, bytes, file.mode === "100755");
  }
  for (const { file, bytes } of contents.filter(({ file }) => file.mode === SYMLINK_MODE)) {
    const path = join(workspace, file.path);
    const target = bytes.toString("utf8");
    const inside = relative(workspace, resolve(dirname(path), target));
    if (inside === ".." || inside.startsWith(`..${sep}`)) throw new BadRequest(`${file.path} links outside the repo`);
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target, path);
  }
}

/** Applies a patch. Matron has already checked it, and theatre doesn't take her word for it. */
export function applyFiles(workspace: string, files: PatchedFile[]): void {
  for (const { path } of files) {
    checkPath(path);
    let at = workspace;
    for (const part of path.split("/")) {
      at = join(at, part);
      if (lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) throw new BadRequest(`${path} goes through a symlink`);
    }
  }
  for (const { path, content, mode } of files) writeFile(workspace, path, content, mode === "100755");
}

function checkPath(path: string): void {
  const why = unsafePath(path);
  if (why) throw new BadRequest(`${JSON.stringify(path)} ${why}`);
}

function writeFile(workspace: string, path: string, content: string | Buffer, executable: boolean): void {
  const full = join(workspace, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  chmodSync(full, executable ? 0o755 : 0o644);
}

/** One hash for everything in the workspace except installed packages. */
export function hashSource(workspace: string): string | null {
  if (!existsSync(workspace)) return null;
  const hash = createHash("sha256");
  const visit = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (name === "node_modules") continue;
      const full = join(dir, name);
      const stat = lstatSync(full);
      if (stat.isDirectory()) {
        visit(full);
        continue;
      }
      const kind = stat.isSymbolicLink() ? "link" : stat.isFile() ? (stat.mode & 0o100 ? "executable" : "file") : "other";
      const content = kind === "link" ? readlinkSync(full) : kind === "other" ? "" : readFileSync(full);
      const digest = createHash("sha256").update(content).digest("hex");
      hash.update(`${JSON.stringify([relative(workspace, full), kind, digest])}\n`);
    }
  };
  visit(workspace);
  return hash.digest("hex");
}
