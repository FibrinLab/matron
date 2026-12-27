"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Window } from "./window.tsx";

type Line = { who: "You" | "Matron"; text: string; stock?: boolean };
type Reply = { text: string; stock: boolean; over: boolean };

const GREETING: Line = { who: "Matron", text: "Visiting hours. You have until I get bored, and I started early. What is it?" };
const LOST: Reply = { text: "The line's gone dead. It's the only thing on this ward that has. Try me again in a minute.", stock: true, over: false };

export function VisitingHours() {
  const [lines, setLines] = useState<Line[]>([GREETING]);
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [over, setOver] = useState(false);
  const fresh = useRef(true);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [lines, waiting]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const message = draft.trim();
    if (!message || waiting) return;
    setLines((now) => [...now, { who: "You", text: message }]);
    setDraft("");
    setWaiting(true);
    const reply = await ask(message, fresh.current);
    fresh.current = reply.over;
    setLines((now) => [...now, { who: "Matron", text: reply.text, stock: reply.stock }]);
    setOver(reply.over);
    setWaiting(false);
    input.current?.focus();
  };

  const startAgain = () => {
    setLines([GREETING]);
    setOver(false);
    input.current?.focus();
  };

  return (
    <Window title="Visiting Hours - Chat with Matron" id="visiting" className="visiting">
      <div className="chat-log" ref={log} role="log" aria-label="Conversation with Matron" tabIndex={0}>
        {lines.map(({ who, text, stock }, index) => (
          <p key={index} className={who === "You" ? "said-you" : "said-matron"}>
            <b>{who}:</b> {text}
            {stock && <small> (stock reply)</small>}
          </p>
        ))}
        {waiting && <p className="said-matron">Matron is looking at you over her glasses. She doesn&apos;t need glasses.</p>}
      </div>
      <form onSubmit={send} className="chat-form">
        <label htmlFor="visit-message">Say something to Matron</label>
        <div>
          <input
            id="visit-message"
            ref={input}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={500}
            autoComplete="off"
            enterKeyHint="send"
          />
          <button type="submit" id="visit-send" disabled={waiting}>
            Send
          </button>
        </div>
      </form>
      {over && (
        <p className="chat-over">
          Visiting hours are over.{" "}
          <button type="button" id="visit-again" onClick={startAgain}>
            Come back tomorrow
          </button>
        </p>
      )}
      <p className="small-print">Matron is played by Claude, or by a list of stock replies when Claude is off shift. Don&apos;t tell her anything private.</p>
    </Window>
  );
}

async function ask(message: string, fresh: boolean): Promise<Reply> {
  try {
    const response = await fetch("/api/visit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message, fresh }),
    });
    return response.ok ? await response.json() : LOST;
  } catch {
    return LOST;
  }
}
