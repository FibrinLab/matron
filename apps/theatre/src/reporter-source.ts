// The custom node:test reporter, kept as text because each service ships as a
// single file. Theatre writes it to disk and loads it through NODE_OPTIONS.
export const REPORTER_SOURCE = String.raw`
import { relative } from "node:path";

export default async function* matronReporter(events) {
  const suites = new Map(); // file -> names of the open suites, by depth
  const seen = new Map(); // id -> times reported
  const files = new Map(); // file -> "passed", or "failed" if the file itself failed
  const line = (value) => JSON.stringify(value) + "\n";

  for await (const { type, data } of events) {
    if (type === "test:start" && data.file) {
      const names = suites.get(data.file) ?? [];
      names.length = data.nesting;
      names.push(data.name);
      suites.set(data.file, names);
    } else if ((type === "test:pass" || type === "test:fail") && data.file) {
      const file = relative(process.cwd(), data.file).replaceAll("\\", "/");
      const failed = type === "test:fail";
      const error = data.details?.error;
      const message = failed ? String(error?.cause?.message ?? error?.message ?? "failed").slice(0, 4000) : undefined;
      if (!files.has(file)) files.set(file, { status: "passed" });
      if (data.nesting === 0 && (data.name === file || data.name === data.file)) {
        // Node reports the file itself when it can't load, crashes or has no tests.
        files.set(file, { status: failed ? "failed" : "passed", message });
        continue;
      }
      if (data.details?.type === "suite") {
        // A suite only repeats its tests' results, except when a hook of its own fails.
        if (!failed || error?.failureType === "subtestsFailed") continue;
      }
      const path = (suites.get(data.file) ?? []).slice(0, data.nesting);
      let id = [file, ...path, data.name].join(" > ");
      const count = (seen.get(id) ?? 0) + 1;
      seen.set(id, count);
      if (count > 1) id += " #" + count;
      const skipped = data.skip !== undefined && data.skip !== false;
      const todo = data.todo !== undefined && data.todo !== false;
      yield line({ id, status: skipped ? "skipped" : todo ? "todo" : failed ? "failed" : "passed", message });
    }
  }
  for (const [id, { status, message }] of files) yield line({ id, status, message });
  yield line({ finished: true });
}
`;
