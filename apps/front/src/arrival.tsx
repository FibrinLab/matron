"use client";

import type { BoardSnapshot } from "@matron/shared";
import { useEffect, useState } from "react";
import { Ward } from "../../reception/src/components/ward.tsx";
import { Window } from "../../reception/src/components/window.tsx";

type Arrived = { board: BoardSnapshot | null; visitor: number };

/** The page is a plain file, so it collects the board when it arrives. */
export function Arrival() {
  const [arrived, setArrived] = useState<Arrived | null>(null);
  useEffect(() => {
    fetch("/api/arrive", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`${response.status}`))))
      // The ward says that it's closed, and keeps asking.
      .catch(() => ({ board: null, visitor: 0 }))
      .then(setArrived);
  }, []);
  // The browser looked for the link's #place before it was on the page.
  useEffect(() => {
    if (arrived && location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [arrived]);

  if (arrived) return <Ward initial={arrived.board} visitor={arrived.visitor} />;
  return (
    <main className="ward">
      <Window title="St Sprite's General Hospital">
        <p role="status">Matron is putting her glasses on. She needs JavaScript to find them.</p>
      </Window>
    </main>
  );
}
