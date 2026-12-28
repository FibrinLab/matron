// Reception's side of a drill, and of the three theatres: passes a visitor's request to Matron, and remembers the last answer
// so that looking at the page never wakes her.
import type { DrillReport } from "@matron/shared";

const HOUR_MS = 60 * 60_000;
export const DRILL_LIMITS = { perVisitor: 5, visitorWindowMs: HOUR_MS, visitors: 2_000, freshMs: 700 } as const;

/** What the page is told. `closed` means that this copy of the ward has nowhere to run a drill. */
export type Answer<Report> = { state: "open" | "closed" | "unreachable" | "enough"; report: Report | null };
export type DrillAnswer = Answer<DrillReport>;

interface Watched {
  busy: boolean;
  refusal: string | null;
}
interface Saved<Report> {
  read(): Report | null;
  write(report: Report): void;
}

export class DrillDesk<Request, Report extends Watched> {
  readonly #matron: string | null;
  readonly #path: string;
  readonly #parse: (value: unknown) => Report;
  readonly #saved: Saved<Report>;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  readonly #visits = new Map<string, number[]>();
  #asking: Promise<Answer<Report>> | null = null;
  #askedAt = -Infinity;

  constructor(options: { matron: string | null; path: "/drills" | "/theatres"; parse: (value: unknown) => Report; saved: Saved<Report>; fetch?: typeof fetch; now?: () => number }) {
    this.#matron = options.matron?.replace(/\/$/, "") ?? null;
    this.#path = options.path;
    this.#parse = options.parse;
    this.#saved = options.saved;
    this.#fetch = options.fetch ?? fetch;
    this.#now = options.now ?? Date.now;
  }

  /** Only asks Matron while a drill is under way, and only once for everybody who is watching. */
  async look(): Promise<Answer<Report>> {
    if (!this.#matron) return { state: "closed", report: null };
    const report = this.#saved.read();
    if (!report?.busy) return { state: "open", report };
    if (!this.#asking || this.#now() - this.#askedAt >= DRILL_LIMITS.freshMs) {
      this.#askedAt = this.#now();
      this.#asking = this.#ask("GET");
    }
    return this.#asking;
  }

  async start(visitor: string, request: Request): Promise<Answer<Report>> {
    if (!this.#matron) return { state: "closed", report: null };
    const now = this.#now();
    const visits = (this.#visits.get(visitor) ?? []).filter((at) => now - at < DRILL_LIMITS.visitorWindowMs);
    if (visits.length >= DRILL_LIMITS.perVisitor) return { state: "enough", report: this.#saved.read() };
    this.#visits.delete(visitor);
    if (this.#visits.size >= DRILL_LIMITS.visitors) this.#visits.delete(this.#visits.keys().next().value!);
    this.#visits.set(visitor, visits);
    const answer = await this.#ask("POST", request);
    // Only a drill that started counts against the visitor.
    if (answer.state === "open" && answer.report?.refusal === null) visits.push(now);
    this.#asking = null;
    return answer;
  }

  async #ask(method: "GET" | "POST", request?: Request): Promise<Answer<Report>> {
    try {
      const response = await this.#fetch(this.#matron + this.#path, {
        method,
        signal: AbortSignal.timeout(20_000),
        ...(request ? { headers: { "content-type": "application/json" }, body: JSON.stringify(request) } : {}),
      });
      // Matron has no such door when she's kept to one theatre.
      if (response.status === 404) return { state: "closed", report: null };
      // 409 is a refusal with a reason, and still a report.
      if (!response.ok && response.status !== 409) throw new Error(`Matron answered ${response.status}`);
      const report = this.#parse(await response.json());
      this.#saved.write({ ...report, refusal: null });
      return { state: "open", report };
    } catch (error) {
      console.error("Drills: Matron can't be reached.", (error as Error).message);
      return { state: "unreachable", report: this.#saved.read() };
    }
  }
}
