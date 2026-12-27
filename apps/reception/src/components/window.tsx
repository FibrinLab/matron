"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

const DENIED = [
  "You don't have permission to close this window. It's holding up the one above it.",
  "Matron saw that. She has put it back.",
  "This window can't be closed. It's painted shut.",
  "Visitors may look, but they may not tidy.",
];

/** A window, as they were in 1995. It rolls up. It does not close. */
export function Window({
  title, id, className = "", tone = "", scrolls = false, children,
}: { title: string; id?: string; className?: string; tone?: string; scrolls?: boolean; children: ReactNode }) {
  const [rolled, setRolled] = useState(false);
  const [denials, setDenials] = useState(0);
  return (
    <section id={id} className={`window ${className} ${rolled ? "rolled" : ""}`} aria-label={title} data-tone={tone}>
      <header className="title-bar">
        <h2>{title}</h2>
        <span className="title-buttons">
          <button type="button" aria-expanded={!rolled} aria-label={`${rolled ? "Unroll" : "Roll up"} ${title}`} onClick={() => setRolled(!rolled)}>
            {rolled ? "□" : "_"}
          </button>
          <button type="button" aria-label={`Close ${title}`} onClick={() => setDenials(denials + 1)}>
            ×
          </button>
        </span>
      </header>
      {/* Something that scrolls has to be reachable by keyboard. */}
      <div className="window-body" hidden={rolled} {...(scrolls ? { tabIndex: 0, role: "group", "aria-label": title } : {})}>
        {children}
      </div>
      {denials > 0 && <Denied key={denials} text={DENIED[(denials - 1 + title.length) % DENIED.length]!} />}
    </section>
  );
}

function Denied({ text }: { text: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  return (
    <dialog ref={dialog} className="denied" aria-labelledby="denied-title">
      <header className="title-bar">
        <h2 id="denied-title">MATRON.EXE</h2>
      </header>
      <form method="dialog">
        <p>
          <b aria-hidden="true">×</b> {text}
        </p>
        <button type="submit">Sorry, Matron</button>
      </form>
    </dialog>
  );
}
