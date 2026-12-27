import type { BoardBed, PublicBed } from "@matron/shared";
import { Ecg } from "./ecg.tsx";
import { Window } from "./window.tsx";

const FINDINGS: Record<string, string> = {
  "main-build-failing": "Main build failing",
  "critical-issue": "Critical issue open for over a day",
  "repeated-failures": "Repeated failures this week",
  "overdue-dependencies": "Dependency updates overdue",
  "stale-pull-request": "Pull request going stale",
  "no-signs-of-life": "No commits for a month",
};

const OUTCOMES: Record<string, string> = {
  RECOVERED: "Recovered",
  REVERSED: "Made worse, and put back",
  REFERRED: "Referred to a human",
  NOT_REPRODUCED: "Well in theatre",
  ABANDONED: "Operation abandoned",
};

const CHECKS = [
  ["restarted", "Theatre restarted as a new process"],
  ["markerGone", "Contamination marker gone"],
  ["sourceMatches", "Source identical to before"],
  ["testsMatch", "Tests match the baseline again"],
] as const;

const patientName = (repo: string) => repo.split("/")[1]!.replace(/^patient-/, "");

export function Bed({
  bed, live, restoring, onPrint,
}: { bed: BoardBed; live: boolean; restoring: boolean; onPrint: (bed: number) => void }) {
  if (bed.private) {
    return (
      <Window title={`Bed ${bed.bed}: private patient`} level={3} className="bed">
        <p className={`status status-${slug(bed.status)}`}>{bed.status}</p>
        <p>The curtains are drawn. That&apos;s all you&apos;re getting.</p>
      </Window>
    );
  }
  const { operation } = bed;
  const attempt = operation?.attempts.at(-1);
  const putting = restoring && operation?.state === "TREATED" && attempt?.verdict === "worse";
  const reversed = operation?.outcome === "REVERSED" && operation.reversal !== null;
  // A test that says "no change" is reversed too, but only harm gets the big dialog.
  const harmful = operation?.attempts.find(({ verdict }) => verdict === "worse");
  const mood = operation?.outcome ? OUTCOMES[operation.outcome]! : operation ? "In theatre" : null;
  return (
    <Window title={`Bed ${bed.bed}: ${patientName(bed.repo)}`} level={3} className={`bed ${putting ? "bed-worse" : ""}`} id={`bed-${bed.bed}`}>
      <div className="vitals">
        <div>
          <p className={`status status-${slug(bed.status)}`}>{bed.status}</p>
          {mood && <p className="outcome">{mood}</p>}
        </div>
        <Score bed={bed} />
      </div>
      {bed.monitored ? <Ecg history={bed.ecg} /> : <p className="unmonitored">Not monitored. There is no CI on this repo.</p>}
      {putting && (
        <div className="dialog" role="alert">
          <p className="dialog-title">MATRON.EXE</p>
          <p className="dialog-text">
            <b aria-hidden="true">×</b>
            <span>I&apos;ve made this worse.</span>
          </p>
          <p>Restoring the checkpoint. Nobody touch anything.</p>
          <div className="progress" aria-hidden="true" />
        </div>
      )}
      <blockquote className="note">
        <p>{bed.note}</p>
      </blockquote>
      {harmful?.before && harmful.after && !putting && (
        <p className="harm">
          Tests passing: <b>{harmful.before.passed} of {harmful.before.total}</b> before, <b>{harmful.after.passed} of {harmful.after.total}</b> after
          treatment.{" "}
          {harmful.before.passed === harmful.after.passed
            ? "Same score, different casualty: it fixed one test and broke another."
            : "Something that worked had stopped working."}
        </p>
      )}
      {(reversed || (operation?.reversal && !operation.outcome)) && operation?.reversal && (
        <div className="evidence">
          <h4>Proof it was put back</h4>
          <ul>
            {CHECKS.map(([key, label]) => (
              <li key={key} className={operation.reversal![key] ? "yes" : "no"}>
                {label}: <b>{operation.reversal![key] ? "yes" : "no"}</b>
              </li>
            ))}
          </ul>
        </div>
      )}
      {operation?.outcome === "RECOVERED" && attempt?.before && attempt.after && (
        <p className="cured">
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
            <a className="button" href={bed.link.url} rel="noreferrer">
              {bed.link.kind === "pull" ? "See the pull request" : "Answer the bleep"}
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
