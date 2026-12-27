"use client";

import { useState } from "react";
import { Window } from "./window.tsx";

const TELLINGS_OFF = [
  "That button is for emergencies. Is this an emergency? No. It's curiosity.",
  "Twice. You pressed it twice.",
  "I have a ward full of failing builds and you're playing with the bleep.",
  "Somewhere, a registrar has just spilled their tea because of you.",
  "I'm writing your name down. I don't know your name. I'm writing it down anyway.",
  "That one went through to the canteen. You've ordered soup.",
  "The soup's here. Nobody wants it. I hope you're pleased.",
  "Fine. Keep pressing. I've disconnected it. It's just you and a plastic button now.",
];

export function BleepButton() {
  const [presses, setPresses] = useState(0);
  return (
    <Window title="BLEEP.EXE" id="bleep" className="bleep">
      <button type="button" id="bleep-button" className="big-red" onClick={() => setPresses(presses + 1)}>
        BLEEP
      </button>
      <p role="status">{presses === 0 ? "Do not press." : TELLINGS_OFF[Math.min(presses, TELLINGS_OFF.length) - 1]}</p>
    </Window>
  );
}
