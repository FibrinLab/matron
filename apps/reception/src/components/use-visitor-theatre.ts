import { useCallback, useEffect, useState } from "react";
import type { Answer } from "../lib/drills.ts";

const POLL_MS = 1_000;

type Watched = { busy: boolean; refusal: "in-progress" | "round" | "limit" | "out-of-service" | null };

const REFUSALS: Record<NonNullable<Watched["refusal"]>, string> = {
  "in-progress": "Somebody's already on the table. You can watch theirs, if you're quiet.",
  round: "I'm on my real round, and I need theatre. Come back in a few minutes.",
  limit: "That's enough for one day. Theatre isn't free. The last one is below.",
  "out-of-service": "Theatre is out of service. I couldn't prove that it was clean, so nobody goes in.",
};
const TROUBLE = {
  closed: "This needs a theatre, and this copy of the ward hasn't got one to spare.",
  unreachable: "I can't get through to theatre. Try again in a minute.",
  enough: "You've had five goes this hour. Other people would like to break things too.",
};

/** Starts something in theatre, and follows it. Everybody on the page sees the same one. */
export function useVisitorTheatre<Report extends Watched>(path: string) {
  const [report, setReport] = useState<Report | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const busy = report?.busy ?? false;

  /** Answers with the report if this visitor's request was taken. */
  const ask = useCallback(
    async (request?: unknown): Promise<Report | null> => {
      try {
        const post = request !== undefined && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) };
        const response = await fetch(path, post || {});
        if (!response.ok) throw new Error(`${response.status}`);
        const answer: Answer<Report> = await response.json();
        if (answer.report) setReport(answer.report);
        const refusal = answer.report?.refusal;
        if (request) setTrouble(answer.state !== "open" ? TROUBLE[answer.state] : refusal ? REFUSALS[refusal] : null);
        return answer.state === "open" && !refusal ? answer.report : null;
      } catch {
        if (request) setTrouble(TROUBLE.unreachable);
        return null;
      }
    },
    [path],
  );

  useEffect(() => void ask(), [ask]);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => !document.hidden && void ask(), POLL_MS);
    return () => clearInterval(timer);
  }, [busy, ask]);

  const start = async (request: unknown): Promise<Report | null> => {
    if (asking || busy) return null;
    setAsking(true);
    setTrouble(null);
    const started = await ask(request);
    setAsking(false);
    return started;
  };
  return { report, trouble, asking, busy, start };
}
