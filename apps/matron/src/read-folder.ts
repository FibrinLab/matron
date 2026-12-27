import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { RepoFile } from "@matron/shared";

/** Reads a folder as repo source. */
export function readFolder(root: string): RepoFile[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => !path.split("/").includes("node_modules") && statSync(join(root, path)).isFile())
    .sort()
    .map((path) => ({ path, mode: "100644", encoding: "utf-8", content: readFileSync(join(root, path), "utf8") }));
}
