"use client";

import { type Observations, POINTS } from "@matron/shared";
import { type FormEvent, useRef, useState } from "react";
import { type CheckUp, examine, opinion, readRepoName } from "../lib/clinic.ts";
import { FINDINGS } from "./bed.tsx";
import { Ecg } from "./ecg.tsx";
import { Window } from "./window.tsx";

const TROUBLE: Record<string, string> = {
  "not-a-repo": "That isn't a repo. I need its name, like owner/repo, or its GitHub link.",
  "not-found": "GitHub has never heard of it. It's misspelled, or it's private, and I don't do home visits.",
  busy: "GitHub says you've asked too many questions. It allows about eight check-ups an hour. Sit down and wait.",
  unreachable: "GitHub isn't answering. I've rung twice.",
};

const WHAT_NEXT: Record<string, string> = {
  stable: "Discharged. She wouldn't treat this one.",
  unwell: "One to watch. She wouldn't operate yet.",
  deteriorating: "She'd put this one on tonight's list.",
  critical: "She'd take this one to theatre first.",
};

/** Anyone can bring a public repo in. It's looked at, and never touched. */
export function Clinic() {
  const [name, setName] = useState("");
  const [trouble, setTrouble] = useState("");
  const [looking, setLooking] = useState(false);
  const [checkUp, setCheckUp] = useState<CheckUp | null>(null);
  const result = useRef<HTMLHeadingElement>(null);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (looking) return;
    const repo = readRepoName(name);
    setCheckUp(null);
    setTrouble(repo ? "" : TROUBLE["not-a-repo"]!);
    if (!repo) return;
    setLooking(true);
    const next = await examine(repo, Date.now());
    setLooking(false);
    if (next.kind === "seen" || next.kind === "archived") {
      setCheckUp(next);
      requestAnimationFrame(() => result.current?.focus());
    } else setTrouble(TROUBLE[next.kind]!);
  }

  return (
    <Window title="WALKIN.EXE - Walk-in clinic" id="clinic" className="clinic">
      <div className="clinic-door">
        <h2 className="lead">Bring your own repo</h2>
        <p>Matron gives any public GitHub repo the same score that she gives her patients. She only looks. She won&apos;t run it, change it or tell its mother.</p>
        <form onSubmit={send}>
          <label htmlFor="clinic-repo">Name or link of a public repo</label>
          <div>
            <input
              id="clinic-repo"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="owner/repo"
              maxLength={200}
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              aria-describedby="clinic-print"
            />
            <button type="submit" id="clinic-go" disabled={looking}>
              {looking ? "Examining" : "Examine it"}
            </button>
          </div>
        </form>
        <p className="clinic-trouble" role="status">
          {looking ? "Cold hands. Hold still." : trouble}
        </p>
        <p className="small-print" id="clinic-print">
          Your browser asks GitHub directly. Matron doesn&apos;t keep the name.
        </p>
      </div>
      {checkUp?.kind === "archived" && (
        <div className="clinic-result">
          <h3 ref={result} tabIndex={-1}>
            {checkUp.repo}
          </h3>
          <blockquote className="note">
            <p>This one&apos;s archived. It has retired. Let it rest.</p>
          </blockquote>
        </div>
      )}
      {checkUp?.kind === "seen" && <Seen {...checkUp} heading={result} />}
    </Window>
  );
}

function Seen({
  repo, url, rews, obs, workflow, tooManyPulls, heading,
}: Extract<CheckUp, { kind: "seen" }> & { heading: React.RefObject<HTMLHeadingElement | null> }) {
  const status = rews.complete ? rews.status : "obs overdue";
  return (
    <div className="clinic-result">
      <h3 ref={heading} tabIndex={-1}>
        <a href={url} rel="noreferrer">
          {repo}
        </a>
      </h3>
      <div className="vitals">
        <div>
          <p className={`status status-${status.replaceAll(" ", "-")}`}>{status}</p>
          {rews.complete && <p className="outcome">{WHAT_NEXT[rews.status]}</p>}
        </div>
        <p className="score">
          <span className="led">{rews.complete ? String(rews.total).padStart(2, "0") : "--"}</span>
          <small>REWS</small>
        </p>
      </div>
      <blockquote className="note">
        <p>{opinion(rews)}</p>
      </blockquote>
      {typeof obs.ci === "object" && <Ecg history={obs.ci.history} />}
      {rews.complete && rews.findings.length > 0 && (
        <ul className="clinic-findings">
          {rews.findings.map((finding) => (
            <li key={finding}>
              {FINDINGS[finding]} <b>+{POINTS[finding]}</b>
            </li>
          ))}
        </ul>
      )}
      <p className="small-print">
        {describeLook(obs, workflow)}
        {tooManyPulls && " It has over 100 open pull requests, so she read the 100 oldest and the 100 most neglected."} <a href="/docs#score">How the score works</a>
      </p>
    </div>
  );
}

function describeLook({ ci }: Observations, workflow: string | null): string {
  if (ci === "overdue") return "GitHub wouldn't show her the builds.";
  if (ci === "not-monitored" || !workflow) return "She found no GitHub Actions builds on the main branch, so nothing was scored for them.";
  return `She read the builds from ${workflow.split("/").at(-1)}, which was her guess at the one that matters.`;
}
