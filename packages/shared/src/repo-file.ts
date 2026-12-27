export type FileMode = "100644" | "100755" | "120000";

/** One file of a patient's source, as read from GitHub. A symlink's content is its target. */
export interface RepoFile {
  path: string;
  mode: FileMode;
  encoding: "utf-8" | "base64";
  content: string;
}

export const SYMLINK_MODE = "120000";
