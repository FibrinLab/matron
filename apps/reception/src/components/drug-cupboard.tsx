"use client";

import { useState } from "react";
import type { Attempt } from "../lib/drug-cupboard.ts";
import { Window } from "./window.tsx";

const REFUSALS = [
  "The drug cupboard is locked, dear.",
  "Still locked. It was locked a moment ago and I haven't gone soft since.",
  "Locked. You're rattling it as though that's ever worked.",
  "I've started a page about you in the incident book. It's mostly this.",
  "Locked. I'd offer you a biscuit to go away, but those are locked up too.",
];

/** Only the refusals are played for laughs. The other two mean something is really wrong. */
const verdict = (result: Attempt["result"], tries: number) =>
  result === "refused"
    ? REFUSALS[Math.min(tries, REFUSALS.length) - 1]
    : result === "opened"
      ? "That should have been locked. Somebody is in a great deal of trouble."
      : "I can't even find the cupboard. Try again in a minute.";

export function DrugCupboard() {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [tries, setTries] = useState(0);
  const [state, setState] = useState<"idle" | "trying" | "failed">("idle");

  const open = async () => {
    setState("trying");
    try {
      const response = await fetch("/api/drug-cupboard", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error(`${response.status}`);
      setAttempt(await response.json());
      setTries((now) => now + 1);
      setState("idle");
    } catch {
      setAttempt(null);
      setState("failed");
    }
  };

  return (
    <Window title="DRUGCUPB.EXE - Controlled drugs" id="cupboard" className="cupboard">
      <div className="cupboard-row">
        <div className="cupboard-try">
          <p>
            Matron&apos;s keys are kept in here. This button makes Reception ask GitHub, through Fly.io&apos;s connector gateway, whose key she
            is holding.
          </p>
          <button type="button" id="cupboard-open" onClick={open} disabled={state === "trying"}>
            {state === "trying" ? "Rattling the door" : "Try the drug cupboard"}
          </button>
          <div role="status">
            {state === "failed" && <p className="cupboard-verdict">The door&apos;s stuck. Try again in a minute.</p>}
            {attempt && (
              <>
                <p className="cupboard-verdict">{verdict(attempt.result, tries)}</p>
                <dl className="terminal">
                  <dt>Asked</dt>
                  <dd>{attempt.request}</dd>
                  <dt>Answer</dt>
                  <dd>
                    {attempt.status ?? "none"} {attempt.message}
                  </dd>
                  <dt>At</dt>
                  <dd>{new Date(attempt.at).toISOString().replace("T", " ").slice(0, 19)} UTC</dd>
                </dl>
                <p>
                  {attempt.real
                    ? "That is the gateway's real answer, with account details removed. It's kept for 30 seconds."
                    : "This is a stand-in, because this copy of the ward isn't running on Fly.io. On the real ward, the gateway answers."}
                </p>
              </>
            )}
          </div>
        </div>
        <Diagram />
      </div>
    </Window>
  );
}

/** Where the keys live. */
function Diagram() {
  return (
    <figure className="diagram">
      <ol>
        <li>
          <b>Reception</b>
          <span>Answers this web page. Has no GitHub connection and no key.</span>
          <em className="refused">Refused at the gateway</em>
        </li>
        <li>
          <b>Operating theatre</b>
          <span>Runs code nobody trusts. Has no connections at all.</span>
          <em className="refused">Refused at the gateway</em>
        </li>
        <li>
          <b>Matron</b>
          <span>May use a short list of GitHub paths. Never sees the key, and merging isn&apos;t on the list.</span>
          <em className="allowed">Allowed, for that list only</em>
        </li>
        <li className="vault">
          <b>Connector gateway</b>
          <span>The only place that holds the keys. It adds one on the way out to GitHub or Claude.</span>
        </li>
      </ol>
      <figcaption>Where the keys live</figcaption>
    </figure>
  );
}
