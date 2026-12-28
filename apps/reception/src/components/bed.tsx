import type { BoardBed, PublicBed } from "@matron/shared";
import { harmDone } from "../lib/sayings.ts";
import { patientName } from "../lib/scene-model.ts";
import { Ecg } from "./ecg.tsx";
import { Window } from "./window.tsx";

export const FINDINGS: Record<string, string> = {
  "main-build-failing": "Main build failing",
  "critical-issue": "Critical issue open for over a day",
  "repeated-failures": "Repeated failures this week",
  "overdue-dependencies": "Dependency updates overdue",
  "stale-pull-request": "Pull request going stale",
  "no-signs-of-life": "No commits for a month",
};

const OUTCOMES: Record<string, string> = {
  RECOVERED: "Fix ready for review",
  REVERSED: "Made worse, and put back",
  REFERRED: "Referred to a human",
  NOT_REPRODUCED: "Well in theatre",
  ABANDONED: "Operation abandoned",
};

export function Bed({
  bed, live, onPrint,
}: { bed: BoardBed; live: boolean; onPrint: (bed: number) => void }) {
  if (bed.private) {
    return (
      <Window title={`Bed ${bed.bed}: private patient`} className="bed" id={`bed-${bed.bed}`}>
        <p className={`status status-${slug(bed.status)}`}>{bed.status}</p>
        <p>The curtains are drawn. That&apos;s all you&apos;re getting.</p>
      </Window>
    );
  }
  const { operation } = bed;
  const attempt = operation?.attempts.at(-1);
  const harmed = harmDone(bed) !== null;
  const mood = operation?.outcome ? OUTCOMES[operation.outcome]! : operation ? "In theatre" : null;
  return (
    <Window title={`Bed ${bed.bed}: ${patientName(bed.repo)}`} className="bed" id={`bed-${bed.bed}`} tone={slug(bed.status)}>
      <div className="vitals">
        <div>
          {/* The score was taken before the operation, so it isn't how the patient is now. */}
          {operation?.outcome && <p className="arrived">Came in</p>}
          <p className={`status status-${slug(bed.status)}`}>{bed.status}</p>
          {mood && <p className={operation?.outcome ? `stamp stamp-${operation.outcome}` : "outcome"}>{mood}</p>}
        </div>
        <Score bed={bed} />
      </div>
      {bed.monitored ? <Ecg history={bed.ecg} /> : <p className="unmonitored">Not monitored. There is no CI on this repo.</p>}
      <blockquote className="note">
        <p>{bed.note}</p>
      </blockquote>
      {harmed && (
        <p className="result">
          <a href="#operation">See how she made it worse, and put it back</a>
        </p>
      )}
      {operation?.outcome === "RECOVERED" && attempt?.before && attempt.after && (
        <p className="result">
          Tests passing: <b>{attempt.before.passed} of {attempt.before.total}</b> before, <b>{attempt.after.passed} of {attempt.after.total}</b> after.
        </p>
      )}
      {(bed.findings.length > 0 || attempt?.diagnosis) && (
        <details>
          <summary>Patient notes</summary>
          <p className="repo">{bed.repo}</p>
          <ul>
            {bed.findings.map((finding) => (
              <li key={finding}>{FINDINGS[finding] ?? finding}</li>
            ))}
          </ul>
          {operation?.attempts.map(
            ({ diagnosis }, index) =>
              diagnosis && (
                <p key={index}>
                  <b>Attempt {index + 1}, Claude&apos;s opinion:</b> {diagnosis}
                </p>
              ),
          )}
        </details>
      )}
      <div className="bed-actions">
        {bed.link &&
          (live ? (
            <a className="button on-github" href={bed.link.url} rel="noreferrer">
              {bed.link.kind === "pull" ? "See her pull request on GitHub" : "See her bleep on GitHub"}
            </a>
          ) : (
            <span className="rehearsed">{bed.link.kind === "pull" ? "Pull request opened (rehearsal)" : "Owner bleeped (rehearsal)"}</span>
          ))}
        {operation?.outcome && (
          <button type="button" id={`print-${bed.bed}`} onClick={() => onPrint(bed.bed)}>
            Print summary
          </button>
        )}
      </div>
    </Window>
  );
}

function Score({ bed }: { bed: PublicBed }) {
  if (bed.total === null) {
    return (
      <p className="score">
        <span className="led">--</span>
        <small>{bed.lastKnown ? `REWS was ${bed.lastKnown.total}, ${bed.lastKnown.hoursAgo} h ago` : "No REWS yet"}</small>
      </p>
    );
  }
  return (
    <p className="score">
      <span className="led">{String(bed.total).padStart(2, "0")}</span>
      <small>REWS{bed.trend ? `, ${bed.trend}` : ""}</small>
    </p>
  );
}

const slug = (status: string) => status.replaceAll(" ", "-");
