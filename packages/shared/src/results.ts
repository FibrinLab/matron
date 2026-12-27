// The one test result format used everywhere (spec section 7).

export type TestStatus = "passed" | "failed" | "skipped" | "todo";

export interface TestResult {
  /**
   * `file > suite > name`. An ID that is only a file path stands for the file
   * itself, which fails when it can't be loaded or crashes.
   */
  id: string;
  status: TestStatus;
  message?: string;
}

export interface SuiteRun {
  /** False when the suite produced no usable results: a crash, a timeout, or no tests. */
  ran: boolean;
  exitCode: number | null;
  durationMs: number;
  tests: TestResult[];
  /** The last 8 KB of output. */
  logTail: string;
}

export const fileOf = (testId: string): string => testId.split(" > ")[0]!;

/** Pass and total counts of real tests, leaving out the entries for whole files. */
export function countTests(run: SuiteRun): { passed: number; total: number } {
  const real = run.tests.filter((test) => test.id.includes(" > "));
  return { passed: real.filter((test) => test.status === "passed").length, total: real.length };
}
