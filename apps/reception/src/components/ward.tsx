"use client";

import type { BoardSnapshot } from "@matron/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Bed } from "./bed.tsx";
import { BleepButton } from "./bleep-button.tsx";
import { DrugCupboard } from "./drug-cupboard.tsx";
import { MATRON_A, MATRON_B, Pixels, TREE } from "./pixels.tsx";
import { VisitingHours } from "./visiting-hours.tsx";
import { Window } from "./window.tsx";

const LIVE_POLL_MS = 5_000;
const QUIET_POLL_MS = 60_000;

const NOTICES = [
  "Visiting hours are whenever Matron says they are",
  "Would the owner of a small red build please report to Bed 2",
  "Do not feed the dependencies",
  "Hand hygiene saves lives. Lockfiles save weekends",
  "The mince pies in the staff room are for staff",
  "It has been 0 days since somebody pushed to main",
];

export function Ward({ initial, visitor }: { initial: BoardSnapshot | null; visitor: number }) {
  const board = useBoard(initial);
  const [calm, setCalm] = useState(false);
  const [printing, setPrinting] = useState<number | null>(null);
  const print = useCallback((bed: number) => {
    // The page has to show the summary before the browser takes its picture.
    flushSync(() => setPrinting(bed));
    window.print();
    setPrinting(null);
  }, []);

  const light = board?.theatre.light ?? "VACANT";
  const printed = board?.beds.find((bed) => bed.bed === printing);
  return (
    <div className={calm ? "ward calm" : "ward"} data-printing={printing !== null}>
      <div className="lights" aria-hidden="true">
        {Array.from({ length: 24 }, (_, index) => (
          <i key={index} />
        ))}
      </div>

      <main>
        <Window title="St Sprite's General Hospital - [WARD.EXE]" className="masthead" heading={false}>
          <div className="masthead-row">
            <Pixels art={TREE} className="tree" />
            <div>
              <h1>St Sprite&apos;s General Hospital</h1>
              <p className="department">Department of Software Emergency Medicine</p>
              <p className="strap">She runs a ward. Your side projects are the patients.</p>
            </div>
            <Pixels art={TREE} className="tree tree-late" />
          </div>
          <div className="notices">
            <p>{NOTICES.join("  ★  ")}</p>
          </div>
        </Window>

        {board?.mode === "rehearsal" && (
          <p className="rehearsal">
            <b>Rehearsal.</b> GitHub is a stand-in and the treatments are scripted. The tests, the harm and the restore are real.
          </p>
        )}

        <div className="corridor" data-light={light.replaceAll(" ", "-")}>
          <p className="theatre-sign" role="status">
            <span>Operating theatre</span>
            <b>{light}</b>
            {board?.theatre.bed && <span>Bed {board.theatre.bed}</span>}
          </p>
          <div className="floor">
            <div className="pacing">
              <Pixels art={MATRON_A} className="step-a" title="Matron, pacing" />
              <Pixels art={MATRON_B} className="step-b" />
            </div>
          </div>
          <p className="round">{describeRound(board)}</p>
        </div>

        {board ? (
          <div className="beds" id="beds">
            {board.beds.map((bed) => (
              <Bed key={bed.bed} bed={bed} live={board.mode === "live"} restoring={light === "RESTORING"} onPrint={print} />
            ))}
          </div>
        ) : (
          <Window title="Ward closed">
            <p>The ward is being mopped. Matron hasn&apos;t done a round yet.</p>
          </Window>
        )}

        <div className="lower">
          <Handover board={board} />
          <div className="stack">
            <VisitingHours />
            <BleepButton />
          </div>
        </div>
        <DrugCupboard />
      </main>

      <footer>
        <p className="counter">
          You are visitor number <span className="led">{String(visitor).padStart(6, "0")}</span>
        </p>
        <p>
          This is a joke about software. It isn&apos;t a medical service, and no patients were harmed, except Bed 3, who was put back.
        </p>
        <p>Best viewed in Internet Explorer 6 at 800 × 600. Last inspected 1998. The inspector has not been seen since.</p>
      </footer>

      <nav className="taskbar" aria-label="Ward">
        <a href="#beds">Beds</a>
        <a href="#handover">Handover</a>
        <a href="#visiting">Visit</a>
        <a href="#cupboard">Drugs</a>
        <button type="button" id="calm" aria-pressed={calm} onClick={() => setCalm(!calm)}>
          {calm ? "Festive again" : "Calm down"}
        </button>
      </nav>

      {printed && !printed.private && board && (
        <article className="discharge">
          <h1>St Sprite&apos;s General Hospital</h1>
          <h2>Discharge summary</h2>
          <dl>
            <dt>Patient</dt>
            <dd>{printed.repo}</dd>
            <dt>Bed</dt>
            <dd>{printed.bed}</dd>
            <dt>Round</dt>
            <dd>{board.round?.id}</dd>
            <dt>Condition</dt>
            <dd>
              {printed.status}, REWS {printed.total ?? "not known"}
            </dd>
          </dl>
          {board.handover?.entries
            .find((entry) => entry.bed === printed.bed)
            ?.lines.map(({ heading, text }) => (
              <p key={heading}>
                <b>{heading}:</b> {text}
              </p>
            ))}
          <p>
            <i>{printed.note}</i>
          </p>
          <p>Signed, Matron</p>
          <p>
            <small>A joke about software. Not a medical document.</small>
          </p>
        </article>
      )}
    </div>
  );
}

function Handover({ board }: { board: BoardSnapshot | null }) {
  const handover = board?.handover;
  return (
    <Window title={`HANDOVER.TXT - Notepad`} id="handover" className="handover">
      {!handover && <p>No handover yet. The night is young.</p>}
      {handover && <p className="handover-date">Round {handover.roundId}</p>}
      {handover?.entries.length === 0 && <p>Nothing to report. I don&apos;t believe it either.</p>}
      {handover?.entries.map((entry) => (
        <article key={entry.bed}>
          <h3>Bed {entry.bed}</h3>
          <dl>
            {entry.lines.map(({ heading, text }) => (
              <div key={heading}>
                <dt>{heading}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
          <p className="remark">{entry.remark}</p>
        </article>
      ))}
    </Window>
  );
}

function describeRound(board: BoardSnapshot | null): string {
  if (!board?.round) return "Matron is having her tea.";
  if (board.round.status === "running") return `Round ${board.round.id} in progress. Shh.`;
  if (board.round.status === "stopped") return `Round ${board.round.id} was stopped by a safety check.`;
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short", timeZone: "Europe/London" });
  return `Last round finished. Board updated ${time.format(board.updatedAt)}.`;
}

/** Polls, because an open connection would keep the Sprite awake and billing. */
function useBoard(initial: BoardSnapshot | null): BoardSnapshot | null {
  const [board, setBoard] = useState(initial);
  const running = useRef(false);
  running.current = board?.round?.status === "running";
  const rehearsal = board?.mode !== "live";
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const schedule = () => {
      clearTimeout(timer);
      // Hidden tabs don't ask at all. A rehearsal is on your own machine, so it can ask as often as it likes.
      if (!stopped && !document.hidden) timer = setTimeout(poll, running.current || rehearsal ? LIVE_POLL_MS : QUIET_POLL_MS);
    };
    const poll = async () => {
      try {
        // The browser sends the ETag, and an unchanged board costs nothing.
        const response = await fetch("/api/board", { cache: "no-cache" });
        if (response.ok) {
          const next: BoardSnapshot | null = await response.json();
          setBoard((now) => (next?.updatedAt === now?.updatedAt ? now : next));
        }
      } catch {
        // The last board stays up. It says when it was updated.
      }
      schedule();
    };
    const onVisible = () => (document.hidden ? clearTimeout(timer) : void poll());
    document.addEventListener("visibilitychange", onVisible);
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [rehearsal]);
  return board;
}
