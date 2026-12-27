import type { PublicBed } from "@matron/shared";
import { Window } from "./window.tsx";

const CHECKS = [
  ["restarted", "Theatre restarted as a new process"],
  ["markerGone", "Contamination marker gone"],
  ["sourceMatches", "Source identical to before"],
  ["testsMatch", "Tests match the baseline again"],
] as const;

export const harmDone = (bed: PublicBed) => bed.operation?.attempts.find(({ verdict }) => verdict === "worse") ?? null;

/** The whole point of the ward: she made it worse, she noticed, and she put it back. */
export function Operation({ bed, name }: { bed: PublicBed; name: string }) {
  const harm = harmDone(bed);
  if (!harm?.before || !harm.after) return null;
  const { before, after } = harm;
  const reversal = bed.operation!.reversal;
  const proved = reversal !== null && CHECKS.every(([key]) => reversal[key]);
  return (
    <Window title={`Operation notes: Bed ${bed.bed}, ${name}`} id="operation" className="operation">
      <ol>
        <li>
          <h3>1. Checkpoint</h3>
          <p className="count">
            {before.passed} of {before.total}
          </p>
          <p>tests passing. Matron saved theatre exactly as it was, before touching anything.</p>
        </li>
        <li>
          <h3>2. Treatment</h3>
          <p className="count">
            {after.passed} of {after.total}
          </p>
          <p>
            tests passing.{" "}
            {before.passed === after.passed ? "It fixed one test and broke another that used to work." : "Something that used to work had stopped."}
          </p>
        </li>
        <li className="worse">
          <h3>3. Verdict</h3>
          <p className="confession">
            <b aria-hidden="true">×</b> I&apos;ve made this worse.
          </p>
          <p>Matron&apos;s own code decides that, by comparing the tests. Claude doesn&apos;t get a vote.</p>
        </li>
        <li className={proved ? "proved" : ""}>
          <h3>4. Put back</h3>
          <div role="status">
            {reversal ? (
              <ul>
                {CHECKS.map(([key, label]) => (
                  <li key={key} className={reversal[key] ? "yes" : "no"}>
                    {label}: <b>{reversal[key] ? "yes" : "no"}</b>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <p>Restoring the checkpoint. Nobody touch anything.</p>
                <div className="progress" aria-hidden="true" />
              </>
            )}
          </div>
        </li>
      </ol>
    </Window>
  );
}
