// The intake and the public site are separate processes. This folder is all they share.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BoardSnapshot } from "@matron/shared";

export const dataDir = (): string => process.env.RECEPTION_DATA ?? ".reception";
const boardFile = () => join(dataDir(), "board.json");

/** Written whole and then moved into place, so a reader never sees half a board. */
function writeWhole(path: string, content: string): void {
  mkdirSync(dataDir(), { recursive: true });
  const draft = `${path}.${process.pid}.tmp`;
  writeFileSync(draft, content);
  renameSync(draft, path);
}

export const saveSnapshot = (snapshot: BoardSnapshot): void => writeWhole(boardFile(), JSON.stringify(snapshot));

/** The latest board, or null before the first one arrives. */
export function readSnapshot(): BoardSnapshot | null {
  try {
    return BoardSnapshot.parse(JSON.parse(readFileSync(boardFile(), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("The saved board can't be read", error);
    return null;
  }
}

/** Changes whenever the board does. */
export function snapshotTag(): string {
  const stat = statSync(boardFile(), { throwIfNoEntry: false });
  return stat ? `"${stat.ino}-${stat.mtimeMs}"` : '"empty"';
}

export function countVisitor(): number {
  const path = join(dataDir(), "visitors");
  let count = 0;
  try {
    count = Number(readFileSync(path, "utf8")) || 0;
  } catch {
    // The first visitor.
  }
  writeWhole(path, String(count + 1));
  return count + 1;
}
