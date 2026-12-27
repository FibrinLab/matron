import type { Drill, PublicBed } from "@matron/shared";
import type { ReactNode } from "react";
import { harmDone } from "../lib/sayings.ts";
import { Window } from "./window.tsx";

const CHECKS = [
  ["restarted", "Theatre restarted as a new process"],
  ["markerGone", "Contamination marker gone"],
  ["sourceMatches", "Source identical to before"],
  ["testsMatch", "Tests match the baseline again"],
] as const;

type Count = Drill["before"];

const VERDICTS = {
  worse: { said: "I've made this worse.", mark: "×", why: "Matron's own code decides that, by comparing the tests." },
  "no-change": { said: "That did nothing.", mark: "–", why: "Nothing broke and nothing was cured. That isn't good enough to keep." },
  better: { said: "That worked.", mark: "✓", why: "On a real round this would be a pull request for a person to read. This is a drill, so it gets undone too." },
} as const;

/** The whole point of the ward: she made it worse, she noticed, and she put it back. */
export function OperationSteps({
  before, after, verdict, happened, judge, reversal, stopped = false, footnote,
}: Pick<Drill, "before" | "after" | "verdict" | "reversal"> & {
  happened: ReactNode;
  /** Who doesn't get a say in the verdict. */
  judge: string;
  stopped?: boolean;
  footnote?: ReactNode;
}) {
  const proved = reversal !== null && CHECKS.every(([key]) => reversal[key]);
  const opinion = verdict && VERDICTS[verdict];
  const waiting = (what: string) => (stopped ? <p>Not reached.</p> : <Waiting>{what}</Waiting>);
  return (
    <ol className="steps">
      <li>
        <h3>1. Checkpoint</h3>
        {before ? (
          <>
            <Tests count={before} />
            <p>tests passing. Matron saved theatre exactly as it was, before touching anything.</p>
          </>
        ) : (
          waiting("Running the tests twice, so I know how ill it was to begin with.")
        )}
      </li>
      <li>
        <h3>2. Treatment</h3>
        {after ? (
          <>
            <Tests count={after} />
            <p>tests passing. {happened}</p>
          </>
        ) : before ? (
          waiting("It's going in. Don't hover.")
        ) : null}
      </li>
      <li className={verdict ? `verdict ${verdict}` : ""}>
        <h3>3. Verdict</h3>
        {opinion && (
          <>
            <p className="confession">
              <b aria-hidden="true">{opinion.mark}</b> {opinion.said}
            </p>
            <p>
              {opinion.why} {verdict === "worse" && judge}
            </p>
          </>
        )}
      </li>
      <li className={proved ? "proved" : ""}>
        <h3>4. Put back</h3>
        {proved && <p className="stamp">Put back</p>}
        <div role="status">
          {reversal ? (
            <ul>
              {CHECKS.map(([key, label]) => (
                <li key={key} className={reversal[key] ? "yes" : "no"}>
                  {label}: <b>{reversal[key] ? "yes" : "no"}</b>
                </li>
              ))}
            </ul>
          ) : after ? (
            waiting("Restoring the checkpoint. Nobody touch anything.")
          ) : null}
        </div>
        {footnote}
      </li>
    </ol>
  );
}

const Tests = ({ count }: { count: NonNullable<Count> }) => (
  <p className="count">
    {count.passed} of {count.total}
  </p>
);

function Waiting({ children }: { children: ReactNode }) {
  return (
    <>
      <p>{children}</p>
      <div className="progress" aria-hidden="true" />
    </>
  );
}

/** What happened to a patient on the last round. */
export function Operation({ bed, name }: { bed: PublicBed; name: string }) {
  const harm = harmDone(bed);
  if (!harm?.before || !harm.after) return null;
  const { before, after } = harm;
  return (
    <Window title={`Operation notes: Bed ${bed.bed}, ${name}`} id="operation" className="operation">
      <OperationSteps
        before={before}
        after={after}
        verdict="worse"
        judge="Claude doesn't get a vote."
        happened={before.passed === after.passed ? "It fixed one test and broke another that used to work." : "Something that used to work had stopped."}
        reversal={bed.operation!.reversal}
      />
    </Window>
  );
}
