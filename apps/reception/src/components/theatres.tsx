"use client";

import { APPROACHES, type Letter, TRIO, type Trio, type TrioReport, type TrioRoom } from "@matron/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { WHEEL_TICKS, drawTrio, trioHeight, trioScene } from "../lib/trio-scene.ts";
import { MATRON_A } from "./pixels.tsx";
import { useVisitorTheatre } from "./use-visitor-theatre.ts";
import { Window } from "./window.tsx";

const FRAME_MS = 100;

/** One patient, three copies, three treatments at the same time. The page only ever shows what was measured. */
export function Theatres({ still }: { still: boolean }) {
  const { report, trouble, asking, busy, start } = useVisitorTheatre<TrioReport>("/api/theatres");
  const [bet, setBet] = useState<Letter | null>(null);
  const trio = asking ? null : (report?.trio ?? null);
  const cleaning = busy && (trio?.step === "done" || trio?.step === "failed");
  return (
    <Window title="THEATRES.EXE - The Parallel Operating Theatre" id="theatres" className="theatres operation">
      <div className="theatres-top">
        <div>
          <p className="lead">Three doctors, three opinions.</p>
          <p>Fortunately, only one of them is getting anywhere near main.</p>
        </div>
        <p>
          {TRIO.complaint} Matron makes three copies of the same patient, gives each a different treatment at the same time, and judges them all against the
          same tests. She keeps the safest one that works. Then she destroys the copies.
        </p>
      </div>
      <Scene trio={trio} still={still} />
      <div className="theatres-go">
        <button type="button" id="theatres-go" className="big-go" onClick={() => void start({ open: true })} disabled={asking || busy}>
          {cleaning ? "Mopping theatre" : asking || busy ? "Operating" : "Open all three theatres"}
        </button>
        <p role="status">{trouble ?? describe(trio)}</p>
      </div>
      <fieldset>
        <legend>Which would you let near main? Pick one before she tells you.</legend>
        <div className="trio">
          {TRIO.treatments.map((treatment, index) => (
            <Theatre key={treatment.letter} treatment={treatment} room={trio?.rooms[index] ?? null} chosen={trio?.chosen === treatment.letter} bet={bet === treatment.letter} onBet={() => setBet(treatment.letter)} />
          ))}
        </div>
      </fieldset>
      {trio && (trio.step === "done" || trio.step === "failed") && <Decision trio={trio} bet={bet} />}
      <p className="small-print">
        {TRIO.author === "Claude" ? "Claude wrote these three treatments when she tried this for real." : "We wrote these three treatments beforehand, so you can read them first."} The copies, the
        tests and the verdicts are made fresh every time.{" "}
        {report?.place === "laptop"
          ? "On this machine each theatre is a separate folder and process."
          : "Each theatre is its own Fly.io Sprite, forked from one checkpoint."}{" "}
        This is a demo patient, so nothing goes to GitHub.
      </p>
    </Window>
  );
}

function describe(trio: Trio | null): string {
  if (!trio) return "The patient is in the corridor. It has been told this won't hurt.";
  switch (trio.step) {
    case "baseline":
      return "Running the tests twice, so I know how ill it was to begin with.";
    case "copying":
      return "Making three copies, and checking each one is exactly as ill as the original.";
    case "treating":
      return "Knives out. All three of them.";
    case "discarding":
      return "I've seen enough. Destroying the copies.";
    case "failed":
      return "That didn't go to plan, so I'm not choosing anybody. The details are below.";
    case "done":
      return trio.chosen ? `Theatre ${trio.chosen}. The other two can explain themselves to me in the office.` : "None of them. I wouldn't let any of these near a cat.";
  }
}

const VERDICTS = { better: "Safe, and it worked", worse: "Made it worse", "no-change": "Did nothing" } as const;
const STEPS: Record<Exclude<TrioRoom["step"], "judged">, string> = {
  waiting: "Not open yet.",
  copying: "Copying the patient, and checking the copy.",
  ready: "Scrubbed up, and waiting for the others.",
  treating: "Operating now.",
  failed: "This theatre couldn't be used, so its treatment wasn't judged.",
};

function Theatre({
  treatment: { letter, diagnosis, path, find, replace }, room, chosen, bet, onBet,
}: { treatment: (typeof TRIO.treatments)[number]; room: TrioRoom | null; chosen: boolean; bet: boolean; onBet: () => void }) {
  const lines = (text: string, mark: string) => text.split("\n").map((line) => `${mark} ${line.trim()}`).join("\n");
  const kept = replace.includes(find);
  return (
    <article className="theatre" data-verdict={room?.verdict ?? ""} data-chosen={chosen} aria-label={`Theatre ${letter}`}>
      <label>
        <input type="radio" name="bet" value={letter} checked={bet} onChange={onBet} />
        <span>
          <b>
            Theatre {letter}: {APPROACHES[letter].name}
          </b>{" "}
          {diagnosis}
        </span>
      </label>
      <figure className="change">
        <figcaption>{path}</figcaption>
        <pre tabIndex={0} aria-label={`Theatre ${letter}'s change`}>
          {!kept && (
            <>
              <del>{lines(find, "-")}</del>
              {"\n"}
            </>
          )}
          <ins>{lines(kept ? replace.replace(find, "").trimEnd() : replace, "+")}</ins>
        </pre>
      </figure>
      <div className="theatre-result">
        {room?.verdict && room.after ? (
          <>
            {chosen && <p className="stamp">Kept</p>}
            <p className="count">
              {room.after.passed} of {room.after.total}
            </p>
            <p className="confession">{VERDICTS[room.verdict]}</p>
            {room.broken.length > 0 && (
              <>
                <p>Broke, and it used to work:</p>
                <ul>
                  {room.broken.map((id) => (
                    <li key={id} className="no">
                      {id.split(" > ").slice(1).join(": ")}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p>{room.discarded ? "Copy destroyed." : "The copy is still here."}</p>
          </>
        ) : (
          <>
            <p>{STEPS[(room?.step ?? "waiting") as keyof typeof STEPS]}</p>
            {room?.step === "treating" && <div className="progress" aria-hidden="true" />}
          </>
        )}
      </div>
    </article>
  );
}

function Decision({ trio, bet }: { trio: Trio; bet: Letter | null }) {
  const { rooms, chosen, before, untouched } = trio;
  const winner = rooms.find(({ letter }) => letter === chosen);
  const worked = rooms.filter(({ verdict }) => verdict === "better").length;
  const timed = rooms.filter((room) => room.startedAt !== null && room.finishedAt !== null) as (TrioRoom & { startedAt: number; finishedAt: number })[];
  return (
    <section className="decision" aria-label="Matron's decision">
      <div>
        <h3>{winner ? `Matron's decision: Theatre ${winner.letter}` : "Matron's decision: none of them"}</h3>
        {winner && (
          <p>
            It fixed what was wrong and broke nothing.{" "}
            {worked === 1 ? "It was the only one that did." : `${worked} of them did, and this one changed the least: ${winner.changedLines} lines.`} Her code decides
            that. Nobody&apos;s opinion comes into it.
          </p>
        )}
        {bet && winner && <p className="bet">{bet === chosen ? `You picked Theatre ${bet} too. Don't let it go to your head.` : `You picked Theatre ${bet}. Step away from the merge button.`}</p>}
        <p>On a real round, the winner becomes a pull request for a person to read. She does this when her first treatment hasn&apos;t helped.</p>
      </div>
      <div>
        <h3>The proof</h3>
        <ul>
          <Check ok={rooms.every(({ identical }) => identical)}>
            Same start: each copy had the same source as the original{before && `, and the same ${before.passed} of ${before.total} tests passing`}
          </Check>
          <Check ok={rooms.every(({ discarded }) => discarded)}>All three copies destroyed</Check>
          <Check ok={untouched === true}>The original was never touched</Check>
        </ul>
      </div>
      {timed.length > 1 && <Timeline rooms={timed} />}
    </section>
  );
}

const Check = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
  <li className={ok ? "yes" : "no"}>
    {children}: <b>{ok ? "yes" : "no"}</b>
  </li>
);

/** When each treatment really started and finished, by Matron's clock. */
function Timeline({ rooms }: { rooms: (TrioRoom & { startedAt: number; finishedAt: number })[] }) {
  const from = Math.min(...rooms.map(({ startedAt }) => startedAt));
  const length = Math.max(1, Math.max(...rooms.map(({ finishedAt }) => finishedAt)) - from);
  const together = Math.min(...rooms.map(({ finishedAt }) => finishedAt)) - Math.max(...rooms.map(({ startedAt }) => startedAt));
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  return (
    <figure className="timeline">
      <figcaption>
        {together > 0 ? `Operated on at the same time for ${seconds(together)}` : "These didn't overlap. Somebody was late."}
      </figcaption>
      <dl>
        {rooms.map(({ letter, startedAt, finishedAt }) => (
          <div key={letter}>
            <dt>{letter}</dt>
            <dd>
              <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
                <rect x={((startedAt - from) / length) * 100} width={((finishedAt - startedAt) / length) * 100} height="10" />
              </svg>
              <span>{seconds(finishedAt - startedAt)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </figure>
  );
}

function Scene({ trio, still }: { trio: Trio | null; still: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const scene = useMemo(() => trioScene(TRIO.patient.replace("patient-", ""), trio), [trio]);
  const now = useRef(scene);
  now.current = scene;

  useEffect(() => {
    const parent = canvas.current!.parentElement!;
    const measure = () => parent.clientWidth > 0 && setWidth(Math.max(150, Math.floor(parent.clientWidth / (parent.clientWidth < 700 ? 2 : 3))));
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const pen = canvas.current!.getContext("2d");
    if (!width || !pen) return;
    if (still) return drawTrio(pen, width, now.current, MATRON_A, WHEEL_TICKS, 0);
    let tick = 0;
    let last = 0;
    let frame = 0;
    let seen = true;
    // The trolleys only set off if somebody was here to see them go.
    let left = now.current.rooms.some(({ look }) => look !== "dark") ? -WHEEL_TICKS : null;
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      if (!seen || time - last < FRAME_MS) return;
      last = time;
      if (now.current.rooms.every(({ look }) => look === "dark")) left = null;
      else left ??= tick;
      drawTrio(pen, width, now.current, MATRON_A, left === null ? 0 : tick - left, tick);
      tick++;
    };
    const observer = new IntersectionObserver(([entry]) => (seen = entry!.isIntersecting));
    observer.observe(canvas.current!);
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [width, still, still ? scene : null]);

  return (
    <div className="trio-scene">
      <canvas ref={canvas} width={width || undefined} height={width ? trioHeight : undefined} role="img" aria-label={describe(trio)} />
    </div>
  );
}
