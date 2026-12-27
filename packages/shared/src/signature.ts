import { createHash } from "node:crypto";
import type { TestResult } from "./results.ts";

/** Removes everything that differs between two occurrences of the same failure. */
export function normaliseMessage(message: string): string {
  return (
    message
      // Colour codes
      .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
      .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?/g, "<time>")
      .replace(/\b\d{1,2}:\d{2}:\d{2}(\.\d+)?\b/g, "<time>")
      .replace(/\b0x[0-9a-f]+\b/gi, "<address>")
      // Absolute paths, POSIX and Windows, with any line and column
      .replace(/(file:\/\/)?(?<![\w.<])(\/[\w.@+~-]+){2,}(:\d+){0,2}/g, "<path>")
      .replace(/\b[A-Za-z]:\\[^\s:'")]+(:\d+){0,2}/g, "<path>")
      // Line numbers after a file name, or written out
      .replace(/(\.[cm]?[jt]sx?)(:\d+){1,2}/g, "$1")
      .replace(/\bline \d+/gi, "line <n>")
      .replace(/\b\d+(\.\d+)?\s?(ms|milliseconds?|s|secs?|seconds?)\b/g, "<duration>")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** The same illness gets the same signature, whenever and wherever it is seen. */
export function failureSignature(failures: Pick<TestResult, "id" | "message">[]): string {
  const lines = failures.map(({ id, message }) => JSON.stringify([id, normaliseMessage(message ?? "")])).sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 12);
}
