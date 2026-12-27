"use client";

import { DRILLS, type Drill as DrillRecord, type DrillId, type DrillReport } from "@matron/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DrillAnswer } from "../lib/drills.ts";
import { OperationSteps } from "./operation.tsx";
import { Window } from "./window.tsx";

const POLL_MS = 1_000;

const REFUSALS: Record<NonNullable<DrillReport["refusal"]>, string> = {
  "in-progress": "Somebody's already on the table. You can watch theirs, if you're quiet.",
  round: "I'm on my real round, and I need theatre. Come back in a few minutes.",
  limit: "That's enough drills for one day. Theatre isn't free. The last one is below.",
  "out-of-service": "Theatre is out of service. I couldn't prove that it was clean, so nobody goes in.",
};
const TROUBLE = {
  closed: "Drills need a theatre, and this copy of the ward hasn't got one.",
  unreachable: "I can't get through to theatre. Try again in a minute.",
  enough: "You've had five goes this hour. Other people would like to break things too.",
};

/** Lets a visitor cause the harm. Everything after the choice is Matron, for real. */
export function Drill() {
  const [chosen, setChosen] = useState<DrillId>(DRILLS[0].id);
  const [report, setReport] = useState<DrillReport | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  /** The drill this visitor started, if they have. */
  const [mine, setMine] = useState<string | null>(null);
  const busy = report?.busy ?? false;

  const ask = useCallback(async (treatment?: DrillId) => {
    try {
      const post = treatment && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ treatment }) };
      const response = await fetch("/api/drill", post || {});
      if (!response.ok) throw new Error(`${response.status}`);
      const answer: DrillAnswer = await response.json();
      if (answer.report) setReport(answer.report);
      const refusal = answer.report?.refusal;
      if (treatment && answer.state === "open" && !refusal) setMine(answer.report?.drill?.id ?? null);
      if (treatment) setTrouble(answer.state !== "open" ? TROUBLE[answer.state] : refusal ? REFUSALS[refusal] : null);
    } catch {
      if (treatment) setTrouble(TROUBLE.unreachable);
    }
  }, []);

  useEffect(() => void ask(), [ask]);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => !document.hidden && void ask(), POLL_MS);
    return () => clearInterval(timer);
  }, [busy, ask]);

  const operate = async () => {
    setAsking(true);
    setTrouble(null);
    await ask(chosen);
    setAsking(false);
  };

  const treatment = DRILLS.find(({ id }) => id === chosen)!;
  const drill = report?.drill ?? null;
  // Theatre is still being cleaned for a few seconds after the result is in.
  const cleaning = busy && (drill?.step === "done" || drill?.step === "failed");
  return (
    <Window title="YOURTURN.EXE - Make it worse yourself" id="drill" className="drill operation">
      <div className="drill-choose">
        <div className="drill-pitch">
          <p className="lead">Go on, then. You do it.</p>
          <p>
            Choose a treatment. Matron gives it to one of her practice patients, runs its tests, and decides whether you&apos;ve helped. Then she puts
            the patient back and proves it.
          </p>
        </div>
        <fieldset>
          <legend>Your treatment</legend>
          {DRILLS.map(({ id, name, pitch }) => (
            <label key={id} data-chosen={id === chosen}>
              <input type="radio" name="treatment" value={id} checked={id === chosen} onChange={() => setChosen(id)} />
              <span>
                <b>{name}</b> {pitch}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="drill-go">
          <Change {...treatment} />
          <button type="button" id="drill-go" onClick={operate} disabled={asking || busy}>
            {cleaning ? "Mopping theatre" : asking || busy ? "Operating" : "Operate"}
          </button>
          <p role="status" className="drill-trouble">
            {trouble}
          </p>
        </div>
      </div>
      {drill && <Result drill={drill} report={report!} mine={drill.id === mine} />}
    </Window>
  );
}

/** The only line that changes, before and after. */
function Change({ patient, path, find, replace }: Pick<(typeof DRILLS)[number], "patient" | "path" | "find" | "replace">) {
  return (
    <figure className="change">
      <figcaption>
        {patient}, {path}
      </figcaption>
      <pre tabIndex={0} aria-label="The change">
        <del>- {find.trim()}</del>
        {"\n"}
        <ins>+ {replace.trim()}</ins>
      </pre>
    </figure>
  );
}

function Result({ drill, report: { place, tally }, mine }: { drill: DrillRecord; report: DrillReport; mine: boolean }) {
  const box = useRef<HTMLElement>(null);
  // On a phone the operation is a screen below the button.
  useEffect(() => {
    if (mine) box.current!.scrollIntoView({ block: "start" });
  }, [mine, drill.id]);
  const { name } = DRILLS.find(({ id }) => id === drill.treatment)!;
  const stopped = drill.step === "failed";
  return (
    <section aria-label="Drill result" className="drill-result" ref={box}>
      <h3>
        {stopped || drill.step === "done" ? "Last drill" : "In theatre now"}: {name}
      </h3>
      {stopped && <p className="drill-trouble">That drill couldn&apos;t be finished, or the patient couldn&apos;t be proved to be back. It counts as a failure below.</p>}
      <OperationSteps
        {...drill}
        judge="You don't get a vote."
        stopped={stopped}
        happened={<Happened {...drill} />}
        footnote={drill.restoreMs !== null && <p>Restored in {(drill.restoreMs / 1000).toFixed(1)} seconds.</p>}
      />
      <p className="small-print">
        {tally.drills > 0 && (
          <b>
            {tally.drills} {tally.drills === 1 ? "drill" : "drills"} so far: {tally.worse} made the patient worse, {tally.putBack} put back and proved, {tally.failed} failed.{" "}
          </b>
        )}
        {place === "sprites"
          ? "This runs on Fly.io Sprites, and the restore is a real checkpoint. No GitHub, no Claude, and no patient records are touched."
          : "On this machine a checkpoint is a copy of a folder. The tests, the harm and the restart are real."}
      </p>
    </section>
  );
}

const short = (id: string) => `“${id.split(" > ").slice(1).join(": ")}”`;
const list = new Intl.ListFormat("en-GB");

function Happened({ fixed, broken }: Pick<DrillRecord, "fixed" | "broken">) {
  if (fixed.length === 0 && broken.length === 0) return "The same ones as before.";
  return (
    <>
      {fixed.length > 0 && <>It fixed {list.format(fixed.map(short))}. </>}
      {broken.length > 0 && <>It broke {list.format(broken.map(short))}, which used to work.</>}
    </>
  );
}
