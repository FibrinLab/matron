"use client";

import { type Observations, POINTS } from "@matron/shared";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type Clerking, type Seen, clerk, shareText } from "../lib/clerking.ts";
import { type CheckUp, examine, readRepoName } from "../lib/clinic.ts";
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
export function Clinic({ onPrint }: { onPrint: (page: ReactNode) => void }) {
  const [name, setName] = useState("");
  const [trouble, setTrouble] = useState("");
  const [looking, setLooking] = useState(false);
  const [checkUp, setCheckUp] = useState<{ kind: "archived"; repo: string } | { kind: "seen"; patient: Seen; clerking: Clerking } | null>(null);
  const result = useRef<HTMLHeadingElement>(null);

  const admit = useCallback(async (typed: string) => {
    const repo = readRepoName(typed);
    setCheckUp(null);
    setTrouble(repo ? "" : TROUBLE["not-a-repo"]!);
    if (!repo) return;
    setLooking(true);
    const now = Date.now();
    const next: CheckUp = await examine(repo, now);
    setLooking(false);
    if (next.kind === "seen" || next.kind === "archived") {
      setCheckUp(next.kind === "seen" ? { kind: "seen", patient: next, clerking: clerk(next, now) } : next);
      requestAnimationFrame(() => result.current?.focus());
    } else setTrouble(TROUBLE[next.kind]!);
  }, []);

  // A shared link brings its patient with it.
  useEffect(() => {
    const shared = new URLSearchParams(location.search).get("repo");
    if (!shared) return;
    setName(shared.slice(0, 200));
    void admit(shared);
  }, [admit]);

  function send(event: FormEvent) {
    event.preventDefault();
    if (!looking) void admit(name);
  }

  return (
    <Window title="WALKIN.EXE - Walk-in clinic" id="clinic" className="clinic">
      <div className="clinic-door">
        <h2 className="lead">Admit your own patient</h2>
        <p>Give Matron any public GitHub repo. She&apos;ll score it as she scores her own patients, tell you what&apos;s wrong, and tell you off. She only looks. She won&apos;t run it, change it or tell its mother.</p>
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
              aria-describedby="clinic-privacy"
            />
            <button type="submit" id="clinic-go" disabled={looking}>
              {looking ? "Examining" : "Admit it"}
            </button>
          </div>
        </form>
        <p className="clinic-trouble" role="status">
          {looking ? "Cold hands. Hold still." : trouble}
        </p>
        <p className="small-print" id="clinic-privacy">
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
      {checkUp?.kind === "seen" && <Admission key={checkUp.patient.repo} {...checkUp} heading={result} onPrint={onPrint} />}
    </Window>
  );
}

function Admission({ patient, clerking, heading, onPrint }: {
  patient: Seen;
  clerking: Clerking;
  heading: React.RefObject<HTMLHeadingElement | null>;
  onPrint: (page: ReactNode) => void;
}) {
  const { repo, url, rews, obs, workflow, tooManyPulls } = patient;
  const [copied, setCopied] = useState("");
  const status = rews.complete ? rews.status : "obs overdue";

  async function share() {
    const text = shareText(patient, clerking, location.origin);
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setCopied("Copied. Paste it wherever you'd like to be ashamed.");
      }
    } catch (error) {
      // Closing the phone's share sheet isn't a problem.
      if ((error as Error).name !== "AbortError") setCopied("Your browser wouldn't share it. Print the certificate instead.");
    }
  }

  return (
    <div className="clinic-result">
      <div className="clinic-sheet">
        <p className="clinic-form">St Sprite&apos;s General Hospital: admission clerking</p>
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
          <p>{clerking.tellingOff}</p>
        </blockquote>
        {typeof obs.ci === "object" && <Ecg history={obs.ci.history} />}
        <ClerkingNotes clerking={clerking} />
        {rews.complete && rews.findings.length > 0 && (
          <ul className="clinic-findings" aria-label="How the score adds up">
            {rews.findings.map((finding) => (
              <li key={finding}>
                {FINDINGS[finding]} <b>+{POINTS[finding]}</b>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="clinic-actions">
        <button type="button" id="clinic-share" onClick={share}>
          Share the telling-off
        </button>
        <button type="button" id="clinic-print" onClick={() => onPrint(<Certificate patient={patient} clerking={clerking} status={status} />)}>
          Print the certificate
        </button>
      </div>
      <p role="status" className="clinic-copied">
        {copied}
      </p>
      <p className="small-print">
        {describeLook(obs, workflow)}
        {tooManyPulls && " It has at least 100 open pull requests, so she read the 100 oldest and the 100 most neglected."} <a href="/docs#score">How the score works</a>
      </p>
    </div>
  );
}

function ClerkingNotes({ clerking }: { clerking: Clerking }) {
  const { complaint, history, examination, diagnosis, treatment, prognosis } = clerking;
  return (
    <dl className="clerking">
      <dt>Presenting complaint</dt>
      <dd>{complaint}</dd>
      <dt>History</dt>
      <dd>{history}</dd>
      <dt>On examination</dt>
      <dd>{examination.join(" ")}</dd>
      <dt>Provisional diagnosis</dt>
      <dd>
        <b>{diagnosis}</b>
      </dd>
      <dt>Recommended treatment</dt>
      <dd>
        <ol>
          {treatment.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </dd>
      <dt>Prognosis</dt>
      <dd>{prognosis}</dd>
    </dl>
  );
}

function Certificate({ patient: { repo, rews }, clerking, status }: { patient: Seen; clerking: Clerking; status: string }) {
  return (
    <div className="certificate">
      <h1>St Sprite&apos;s General Hospital</h1>
      <h2>Certificate of admission</h2>
      <p>This is to certify that</p>
      <p className="certified">{repo}</p>
      <p>
        was brought in on {new Intl.DateTimeFormat("en-GB", { dateStyle: "long" }).format(new Date())}, and found to be <b>{status}</b>
        {rews.complete && `, with a Repository Early Warning Score of ${rews.total}`}.
      </p>
      <ClerkingNotes clerking={clerking} />
      <blockquote>{clerking.tellingOff}</blockquote>
      <p>Signed, Matron</p>
      <p>
        <small>A joke about software. Not a medical document, and not an official anything.</small>
      </p>
    </div>
  );
}

function describeLook({ ci }: Observations, workflow: string | null): string {
  if (ci === "overdue") return "GitHub wouldn't show her the builds.";
  if (ci === "not-monitored" || !workflow) return "She found no GitHub Actions builds on the main branch, so nothing was scored for them.";
  return `She read the builds from ${workflow.split("/").at(-1)}, which was her guess at the one that matters.`;
}
