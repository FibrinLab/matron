// Matron's own lines, for when Claude is off shift. None of them may state a fact that code didn't check.
import type { Finding } from "@matron/shared";
import type { BleepReason } from "./correspondence.ts";
import type { Outcome } from "./memory.ts";

/** The same seed always gets the same line, so a remark doesn't change while somebody is reading it. */
export function pick(lines: readonly string[], seed: string): string {
  let hash = 0;
  for (const char of seed) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return lines[hash % lines.length]!;
}

export const AFTER_OPERATION: Record<Outcome, readonly string[]> = {
  RECOVERED: [
    "Sitting up and asking for toast. Do try to look after this one.",
    "Fixed. It was a small thing. It's always a small thing, in the last place anybody wanted to look.",
    "Much better. I've left a pull request on the end of the bed, where even you will see it.",
    "Recovered. I'd like to say it was difficult, but I was finished before the kettle was.",
  ],
  // Every one of these opens with the same admission. It isn't a place for being clever.
  REVERSED: [
    "I made this worse. I have put it back as I found it. It needs a human, and I need a biscuit.",
    "I made this worse. I have put it back as I found it. Nobody saw, apart from everyone reading this.",
    "I made this worse. I have put it back as I found it. I've written myself up, and I was very stern.",
  ],
  REFERRED: [
    "This is above my pay grade, and I set my own pay grade.",
    "This one needs a person. I looked around the ward for one, and then I thought of you.",
    "I know when to put the scissors down. It's a rarer skill than you'd think.",
  ],
  NOT_REPRODUCED: [
    "Perfectly well the moment I looked at it. Typical.",
    "It fails at home and behaves beautifully here. I've met its sort, and I've met their parents.",
    "Nothing wrong with it in theatre. It just wanted the attention.",
  ],
  ABANDONED: [
    "That didn't go to plan, and I won't pretend that it did.",
    "I stopped. There's no shame in stopping. There's a form, but there's no shame.",
  ],
};

/** When there was harm but the four checks didn't all pass, or nothing was ever applied. */
export const NOT_PROVED = ["I tried, and it needs a human."];

export const OBS_OVERDUE = [
  "I can't look after what I can't see. GitHub has drawn the curtains.",
  "No observations tonight. I stood by the bed with a clipboard and felt foolish.",
];
export const NOT_MONITORED = [
  "No tests, no monitor, no idea. I expected better.",
  "It says it feels fine. They all say that. Get it some tests.",
];
export const STABLE = [
  "Resting comfortably. Don't touch it.",
  "Nothing wrong with it. I checked twice, out of spite.",
  "Quiet, clean and no trouble to anyone. I don't know where it gets that from. Not you.",
];
export const WATCHING = [
  "I have my eye on this one. It knows what it did.",
  "Not right. I've moved it nearer the desk, where I can be disappointed in it properly.",
];
/** What she says about an ailment, sickest first. The board and the handover list the ailments themselves. */
export const COMPLAINTS: [Finding, readonly string[]][] = [
  ["main-build-failing", WATCHING],
  ["critical-issue", ["Somebody marked this critical and then went home. I'm still here. I'm always still here."]],
  ["repeated-failures", ["It keeps falling over, being picked up, and falling over again. So does the registrar, but I can't roll him back."]],
  ["stale-pull-request", ["There's a pull request in here that nobody has visited. It's stopped asking."]],
  ["overdue-dependencies", ["The dependencies want changing. Nobody likes doing it, which is why it smells."]],
  ["no-signs-of-life", ["Nobody has been to see it for a month. I've been reading it the changelog."]],
];

/** What the board says while an operation is under way. */
export const IN_THEATRE = {
  waiting: ["I haven't got to this one yet.", "Not this one's turn yet. It can wait like everybody else."],
  ADMITTED: ["Off to theatre. Nobody panic.", "Off to theatre. It's been told to think about what it did."],
  BASELINED: [
    "Baseline taken, so I'll know if I make it worse. Claude is reading the notes.",
    "I've written down exactly how broken it was. Claude is reading the notes, and pulling a face.",
  ],
  DIAGNOSED: ["We have a diagnosis. Whether it's right is another matter.", "Claude says it knows what's wrong. We'll see about that."],
  TREATED: ["Treatment is going in. Don't hover.", "Treatment is going in. If you must pace, pace quietly."],
  worse: ["I've made this worse. I'm putting it back.", "I've made this worse. I'm putting it back. Look at something else for a moment."],
  nothing: ["That did nothing. I'm putting it back.", "That did nothing whatsoever. I'm putting it back and we'll say no more."],
} as const;

/** The first line of a pull request. */
export const PULL_OPENING = [
  "I've been in. The build was failing, and now it isn't. Please read this before you approve it, and not in the lift.",
  "Good morning. Something in here was broken and I've mended it. You needn't thank me. You need to review it.",
  "This was failing when I came on shift. It's better now. I haven't merged it, because I'm not allowed to, because somebody sensible wrote the rules.",
];

/** The first line of a bleep, by what it's for. */
export const BLEEP_OPENING: Record<BleepReason, readonly string[]> = {
  abandoned: ["I started an operation and had to stop. I'd rather you heard it from me."],
  critical: ["Put the coffee down."],
  "critical-issue": ["Somebody wrote \"critical\" on this and left it on the side. I've picked it up. I'd like you to take it off me."],
  ineligible: ["I went to admit this one and couldn't. I've seen better paperwork on a sandwich."],
  "needs-a-person": [
    "This one needs a person. You're the nearest thing I've got.",
    "I've done what I can here, which I'll admit wasn't much. It's your turn.",
  ],
  "not-reproduced": ["Your build is ill at home and perfectly well in my theatre. One of us is being lied to."],
  "safety-check": ["I've stopped the round. This isn't one of my moods."],
};
