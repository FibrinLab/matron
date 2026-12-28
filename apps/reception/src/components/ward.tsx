"use client";

import type { BoardSnapshot, PublicBed } from "@matron/shared";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { notices } from "../lib/notices.ts";
import { harmDone } from "../lib/sayings.ts";
import { patientName } from "../lib/scene-model.ts";
import { useStill } from "./use-still.tsx";
import { Bed } from "./bed.tsx";
import { BleepButton } from "./bleep-button.tsx";
import { Clinic } from "./clinic.tsx";
import { Drill } from "./drill.tsx";
import { DrugCupboard } from "./drug-cupboard.tsx";
import { Hospital } from "./hospital.tsx";
import { Operation } from "./operation.tsx";
import { Pixels, TREE } from "./pixels.tsx";
import { Speech } from "./speech.tsx";
import { Theatres } from "./theatres.tsx";
import { VisitingHours } from "./visiting-hours.tsx";
import { Window } from "./window.tsx";

const LIVE_POLL_MS = 5_000;
const QUIET_POLL_MS = 60_000;

export function Ward({ initial, visitor }: { initial: BoardSnapshot | null; visitor: number }) {
  const board = useBoard(initial);
  const [calm, setCalm] = useState(false);
  const still = useStill(calm);
  const [printing, setPrinting] = useState<ReactNode>(null);
  const print = useCallback((page: ReactNode) => {
    // The page has to show the document before the browser takes its picture.
    flushSync(() => setPrinting(page));
    window.print();
    setPrinting(null);
  }, []);

  const light = board?.theatre.light ?? "VACANT";
  // One set of operation notes is enough for a page: the first bed that was harmed.
  const operated = board?.beds.filter((bed) => !bed.private && harmDone(bed) !== null).slice(0, 1) as PublicBed[] | undefined ?? [];
  return (
    <div className={calm ? "ward calm" : "ward"} data-printing={printing !== null}>
      <header className="hospital">
        <div className="sign">
          <Pixels art={TREE} className="tree" />
          <div>
            <h1>
              St Spr<i>i</i>te&apos;s General Hospital
            </h1>
            <p>
              <b>Department of Software Emergency Medicine.</b> She runs a ward. Your side projects are the patients. <a href="#clinic">Bring yours in</a>, or read <a href="/docs">how she works</a>.
            </p>
          </div>
        </div>
        <Hospital board={board} still={still} />
        <Speech board={board} still={still} />
        <div className="noticeboard" data-light={light.replaceAll(" ", "-")}>
          <p className="theatre-sign" role="status">
            Theatre{board?.theatre.bed ? `, Bed ${board.theatre.bed}` : ""}: <b>{light}</b>
          </p>
          <a className="button your-turn" href="#theatres">
            Open three theatres
          </a>
          <a className="button your-turn" href="#drill">
            Beat Matron
          </a>
          {board && (
            <a className="button" href="#round">
              {board.mode === "live" ? "See her real round" : "See her round"}
            </a>
          )}
          <p className="round">{describeRound(board)}</p>
        </div>
        {board?.mode === "rehearsal" && (
          <p className="rehearsal">
            <b>Rehearsal.</b> GitHub is a stand-in and the treatments are scripted. The tests, the harm and the restore are real.
          </p>
        )}
      </header>
      <main>
        {board ? (
          <>
            <RealRound board={board} />
            <div className="beds" id="beds">
              {board.beds.map((bed) => (
                <Bed key={bed.bed} bed={bed} live={board.mode === "live"} onPrint={() => !bed.private && print(<Summary bed={bed} board={board} />)} />
              ))}
            </div>
            {operated.map((bed) => (
              <Operation key={bed.bed} bed={bed} name={patientName(bed.repo)} />
            ))}
          </>
        ) : (
          <Window title="Ward closed" id="beds">
            <p>The ward is being mopped. Matron hasn&apos;t done a round yet, and she won&apos;t be hurried by the likes of you.</p>
          </Window>
        )}

        <div className="part practice" id="practice">
          <h2>Practice: your turn</h2>
          <p>Nothing here touches the real patients or GitHub. You choose the treatment, and Matron deals with the consequences.</p>
        </div>
        <Theatres still={still} />
        <Drill />
        <Clinic onPrint={print} />

        <div className="pair pair-talk">
          <Handover board={board} />
          <VisitingHours />
        </div>
        <div className="pair pair-cupboard">
          <DrugCupboard />
          <BleepButton />
        </div>
      </main>

      <footer>
        <div className="notices">
          <p>{notices(board).join("  ★  ")}</p>
        </div>
        <p className="counter">
          You are visitor number <span className="led">{String(visitor).padStart(6, "0")}</span>
        </p>
        <p>
          This is a joke about software. It isn&apos;t a medical service, and {harmReport(board)}
        </p>
        <p>
          Built by <a href="/docs#author">Dr Akanimoh Osutuk</a>. <a href="/docs">Read how she works</a>.
        </p>
        <p>Best viewed in Internet Explorer 6 at 800 × 600. Last inspected 1998. The inspector has not been seen since.</p>
      </footer>

      <nav className="taskbar" aria-label="Ward">
        <a href="#round">Round</a>
        <a href="#theatres">Theatres</a>
        <a href="#drill">Beat her</a>
        {operated.length > 0 && <a href="#operation">Notes</a>}
        <a href="#handover">Handover</a>
        <a href="#visiting">Visit</a>
        <a href="#cupboard">Drugs</a>
        <button type="button" id="calm" aria-pressed={calm} onClick={() => setCalm(!calm)}>
          <span>{calm ? "Move about" : "Keep still"}</span>
        </button>
      </nav>

      {printing && <article className="discharge">{printing}</article>}
    </div>
  );
}

function Summary({ bed, board }: { bed: PublicBed; board: BoardSnapshot }) {
  return (
    <>
      <h1>St Sprite&apos;s General Hospital</h1>
      <h2>Discharge summary</h2>
      <dl>
        <dt>Patient</dt>
        <dd>{bed.repo}</dd>
        <dt>Bed</dt>
        <dd>{bed.bed}</dd>
        <dt>Round</dt>
        <dd>{board.round?.id}</dd>
        <dt>Condition</dt>
        <dd>
          {bed.status}, REWS {bed.total ?? "not known"}
        </dd>
      </dl>
      {board.handover?.entries
        .find((entry) => entry.bed === bed.bed)
        ?.lines.map(({ heading, text }) => (
          <p key={heading}>
            <b>{heading}:</b> {text}
          </p>
        ))}
      <p>
        <i>{bed.note}</i>
      </p>
      <p>Signed, Matron</p>
      <p>
        <small>A joke about software. Not a medical document.</small>
      </p>
    </>
  );
}

/** What she did by herself, kept well apart from what visitors do for practice. */
function RealRound({ board }: { board: BoardSnapshot }) {
  const links = board.beds.flatMap((bed) => (!bed.private && bed.link ? [{ name: patientName(bed.repo).replace(/^./, (letter) => letter.toUpperCase()), ...bed.link }] : []));
  return (
    <div className="part real" id="round">
      <h2>{board.mode === "live" ? "The real round" : "The round"}: Matron on her own</h2>
      <p>
        She examined these repos, chose who needed an operation and did it herself. {board.mode === "live" && "Claude wrote the treatments, and nobody told her what was wrong or what to do."}
      </p>
      {board.mode === "live" && links.length > 0 && (
        <ul>
          {links.map(({ name, kind, url }) => (
            <li key={url}>
              <a className="button on-github" href={url} rel="noreferrer">
                {kind === "pull" ? `Her fix for ${name}, on GitHub` : `Her bleep about ${name}, on GitHub`}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Handover({ board }: { board: BoardSnapshot | null }) {
  const handover = board?.handover;
  return (
    <Window title={`HANDOVER.TXT - Notepad`} id="handover" className="handover" scrolls>
      {!handover && <p>No handover yet. The night is young, and so is the registrar.</p>}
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

/** The footer's claim that nobody was harmed has to be true. */
function harmReport(board: BoardSnapshot | null): string {
  const harmed = board?.beds.filter((bed): bed is PublicBed => !bed.private && harmDone(bed) !== null) ?? [];
  if (harmed.length === 0) return "no patients were harmed.";
  const back = harmed.every(({ operation }) => operation?.outcome === "REVERSED" || operation?.outcome === "RECOVERED");
  const beds = `${harmed.length === 1 ? "Bed" : "Beds"} ${harmed.map(({ bed }) => bed).join(" and ")}`;
  return `no patients were harmed, except ${beds}, ${back ? `who ${harmed.length === 1 ? "was" : "were"} put back.` : "which we are dealing with."}`;
}

function describeRound(board: BoardSnapshot | null): string {
  if (!board?.round) return "Matron is having her tea.";
  if (board.round.status === "running") return `Round ${board.round.id} in progress. Shh.`;
  if (board.round.status === "stopped") return `Round ${board.round.id} was stopped by a safety check.`;
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short", timeZone: "Europe/London" });
  return `Round finished. Updated ${time.format(board.updatedAt)}.`;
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
