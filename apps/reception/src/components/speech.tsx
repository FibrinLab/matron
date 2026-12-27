"use client";

import type { BoardSnapshot } from "@matron/shared";
import { useEffect, useState } from "react";
import { type Line, sayings } from "../lib/sayings.ts";
import { MATRON_FACE, Pixels } from "./pixels.tsx";

const TYPE_MS = 28;

/** Matron, at the front of the stage. She starts with the news, and there's more if you ask for it. */
export function Speech({ board, still }: { board: BoardSnapshot | null; still: boolean }) {
  const lines = sayings(board);
  const news = lines[0]!.text;
  const [at, setAt] = useState({ news, index: 0 });
  // New news starts her again from the top.
  const index = at.news === news ? at.index % lines.length : 0;
  const line = lines[index]!;
  return (
    <section className="speech" aria-label="Matron says">
      <Pixels art={MATRON_FACE} className="portrait" />
      <div>
        <p className="speaker">{line.about}</p>
        <Typed key={line.text} line={line} still={still} />
      </div>
      <button type="button" id="speech-next" onClick={() => setAt({ news, index: index + 1 })}>
        Go on
      </button>
    </section>
  );
}

/** Types itself out for people who are watching. Anyone listening gets the whole line at once. */
function Typed({ line, still }: { line: Line; still: boolean }) {
  const [shown, setShown] = useState(line.text.length);
  useEffect(() => {
    if (still) return setShown(line.text.length);
    setShown(0);
    const timer = setInterval(() => setShown((count) => (count >= line.text.length ? (clearInterval(timer), count) : count + 1)), TYPE_MS);
    return () => clearInterval(timer);
  }, [line.text, still]);
  return (
    <p className="summary" role="status">
      <span className="heard">{line.text}</span>
      <span aria-hidden="true">
        {line.text.slice(0, shown)}
        <span className="unsaid">{line.text.slice(shown)}</span>
      </span>
    </p>
  );
}
