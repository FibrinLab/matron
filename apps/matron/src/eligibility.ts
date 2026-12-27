/** Why theatre can't run this repo's tests, or null if it can (spec section 6). */
export function unfitForTheatre(packageJson: string | undefined, hasLockfile: boolean): string | null {
  if (!hasLockfile) return "there's no package-lock.json.";
  let script: unknown;
  try {
    script = JSON.parse(packageJson ?? "")?.scripts?.test;
  } catch {
    return "there's no readable package.json.";
  }
  return typeof script === "string" && /\bnode\b[^&|;]*\s--test\b/.test(script) ? null : "its test script doesn't use node --test.";
}
