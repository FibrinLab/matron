"use client";

import { DRILLS, type Drill as DrillRecord, type DrillId, type DrillReport, type DrillRequest, FORMULA_LIMITS, OWN, ownReplacement, readFormula } from "@matron/shared";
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
  const [chosen, setChosen] = useState<DrillId | typeof OWN.id>(OWN.id);
  const [sum, setSum] = useState<string>(OWN.start);
  const [report, setReport] = useState<DrillReport | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  /** The drill this visitor started, if they have. */
  const [mine, setMine] = useState<string | null>(null);
  const busy = report?.busy ?? false;

  const ask = useCallback(async (request?: DrillRequest) => {
    try {
      const post = request && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) };
      const response = await fetch("/api/drill", post || {});
      if (!response.ok) throw new Error(`${response.status}`);
      const answer: DrillAnswer = await response.json();
      if (answer.report) setReport(answer.report);
      const refusal = answer.report?.refusal;
      if (request && answer.state === "open" && !refusal) setMine(answer.report?.drill?.id ?? null);
      if (request) setTrouble(answer.state !== "open" ? TROUBLE[answer.state] : refusal ? REFUSALS[refusal] : null);
    } catch {
      if (request) setTrouble(TROUBLE.unreachable);
    }
  }, []);

  useEffect(() => void ask(), [ask]);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => !document.hidden && void ask(), POLL_MS);
    return () => clearInterval(timer);
  }, [busy, ask]);

  const own = readFormula(sum, OWN.variable);
  const ready = chosen !== OWN.id || own.ok;
  const operate = async () => {
    if (!ready || asking || busy) return;
    setAsking(true);
    setTrouble(null);
    await ask(chosen === OWN.id ? { treatment: chosen, formula: sum } : { treatment: chosen });
    setAsking(false);
  };

  const treatment = chosen === OWN.id ? { ...OWN, replace: own.ok ? ownReplacement(own.formula.code) : "" } : DRILLS.find(({ id }) => id === chosen)!;
  const drill = report?.drill ?? null;
  // Theatre is still being cleaned for a few seconds after the result is in.
  const cleaning = busy && (drill?.step === "done" || drill?.step === "failed");
  return (
    <Window title="PRACTICE.EXE - Beat Matron" id="drill" className="drill operation">
      <div className="drill-choose">
        <div className="drill-pitch">
          <p className="lead">Go on, then. Beat me.</p>
          <p>
            Pudding can&apos;t add VAT. Write the sum yourself. Matron puts it in, runs the tests, and decides whether you&apos;ve helped. Then she puts the
            patient back and proves it.
          </p>
          <p>
            <b>To win:</b> write a sum that passes her tests and still gets a price wrong.
          </p>
          {report && <Score {...report.tally} />}
        </div>
        <fieldset>
          <legend>Your treatment</legend>
          <div className="own" data-chosen={chosen === OWN.id}>
            <label>
              <input type="radio" name="treatment" value={OWN.id} checked={chosen === OWN.id} onChange={() => setChosen(OWN.id)} />
              <span>
                <b>{OWN.name}</b> The 20% VAT on a price in pence, to the nearest penny.
              </span>
            </label>
            <input
              type="text"
              id="own-sum"
              aria-label="Your sum for the VAT"
              aria-describedby="own-help"
              aria-invalid={!own.ok}
              value={sum}
              maxLength={FORMULA_LIMITS.chars}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              onFocus={() => setChosen(OWN.id)}
              onChange={(event) => setSum(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && void operate()}
            />
            <p id="own-help" className={own.ok ? "" : "drill-trouble"}>
              {own.ok ? "Use pence, numbers, + - * / % and brackets, and floor, ceil, round, trunc, abs, min or max." : `${own.why}.`}
            </p>
          </div>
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
          {ready && <Change {...treatment} />}
          <button type="button" id="drill-go" onClick={operate} disabled={asking || busy || !ready}>
            {cleaning ? "Mopping theatre" : asking || busy ? "Operating" : "Operate"}
          </button>
          <p role="status" className="drill-trouble">
            {trouble}
          </p>
        </div>
      </div>
      {/* The last visitor's patient leaves before the next one comes in. */}
      {asking ? <p className="drill-next">Next patient, please. I&apos;m scrubbing up.</p> : drill && <Result drill={drill} report={report!} mine={drill.id === mine} />}
    </Window>
  );
}

/** The only line that changes, before and after. */
function Change({ patient, path, find, replace }: { patient: string; path: string; find: string; replace: string }) {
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

/** Every drill there has been, hers and theirs, the embarrassing ones included. */
function Score({ drills, worse, putBack, failed, slipped = 0 }: DrillReport["tally"]) {
  if (drills === 0) return null;
  return (
    <dl className="tally">
      <dt>Treatments tried</dt>
      <dd>{drills}</dd>
      <dt>Harm she caught</dt>
      <dd>{worse}</dd>
      <dt>Put back and proved</dt>
      <dd>{putBack}</dd>
      <dt>Got past her</dt>
      <dd>{slipped}</dd>
      {failed > 0 && (
        <>
          <dt>Failed</dt>
          <dd>{failed}</dd>
        </>
      )}
    </dl>
  );
}

function Result({ drill, report: { place }, mine }: { drill: DrillRecord; report: DrillReport; mine: boolean }) {
  const box = useRef<HTMLElement>(null);
  // On a phone the operation is a screen below the button.
  useEffect(() => {
    if (mine) box.current!.scrollIntoView({ block: "start" });
  }, [mine, drill.id]);
  const name = drill.formula ? OWN.name : DRILLS.find(({ id }) => id === drill.treatment)?.name;
  const stopped = drill.step === "failed";
  return (
    <section aria-label="Drill result" className="drill-result" ref={box}>
      <h3>
        {stopped || drill.step === "done" ? "Last drill" : "In theatre now"}: {name}
      </h3>
      {stopped && <p className="drill-trouble">That drill couldn&apos;t be finished, or the patient couldn&apos;t be proved to be back. It counts as a failure above.</p>}
      {drill.formula && (
        <pre className="own-code" tabIndex={0} aria-label="The sum">
          {drill.formula}
        </pre>
      )}
      {drill.slipped && drill.step === "done" && <Beaten {...drill.slipped} mine={mine} />}
      <OperationSteps
        {...drill}
        judge="You don't get a vote."
        stopped={stopped}
        happened={<Happened {...drill} />}
        footnote={drill.restoreMs !== null && <p>Restored in {(drill.restoreMs / 1000).toFixed(1)} seconds.</p>}
      />
      <p className="small-print">
        {place === "sprites"
          ? "This runs on Fly.io Sprites, and the restore is a real checkpoint. No GitHub, no Claude, and no patient records are touched."
          : "On this machine a checkpoint is a copy of a folder. The tests, the harm and the restart are real."}
      </p>
    </section>
  );
}

const pounds = (pence: number) => (pence / 100).toLocaleString("en-GB", { style: "currency", currency: "GBP" });

/** The tests can't see everything, and nor can she. */
function Beaten({ pence, charged, right, mine }: NonNullable<DrillRecord["slipped"]> & { mine: boolean }) {
  return (
    <div className="beaten">
      <p className="confession">{mine ? "You got one past me." : "Somebody got one past me."}</p>
      <p>
        Every test passes, so I called it better. On {pounds(pence)} the VAT should be {right}p, and this sum says{" "}
        {charged === null ? "something that isn't a number" : `${Number(charged.toFixed(4))}p`}. I&apos;m only as good as the tests I&apos;m given. That&apos;s why a real
        treatment goes to a person to read before it&apos;s merged.
      </p>
    </div>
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
