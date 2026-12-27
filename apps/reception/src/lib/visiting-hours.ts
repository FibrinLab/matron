// Visiting Hours: who may speak to Matron, how much, and what she says when Claude can't answer.
import { randomUUID } from "node:crypto";
import type { BoardSnapshot } from "@matron/shared";
import { stockReply } from "./stock-replies.ts";

const MINUTE_MS = 60_000;

export const LIMITS = {
  messageLength: 500,
  /** Counts both sides. */
  conversationMessages: 12,
  perVisitor: 10,
  visitorWindowMs: 10 * MINUTE_MS,
  perDay: 500,
  /** Memory is finite, and so is the waiting room. */
  visitors: 2_000,
  idleMs: 60 * MINUTE_MS,
} as const;

export type Line = { role: "user" | "assistant"; content: string };
export type Reply = {
  text: string;
  /** True when this is a scripted line and not Claude. */
  stock: boolean;
  /** True when the conversation is finished, and the next message starts a new one. */
  over: boolean;
};
/** Asks Claude. Null means no usable answer. */
export type Answer = (conversation: Line[]) => Promise<string | null>;

/** Counts the calls to Claude made on one day. It has to survive a restart, or a restart would refill the budget. */
export interface DailyCount {
  read(day: string): number;
  write(day: string, count: number): void;
}

type Visitor = { lines: Line[]; sentAt: number[]; seenAt: number; waiting: boolean };

export class VisitingHours {
  readonly #visitors = new Map<string, Visitor>();
  readonly #answer: Answer | null;
  readonly #daily: DailyCount;
  readonly #now: () => number;
  readonly #readBoard: () => BoardSnapshot | null;

  constructor(options: { answer: Answer | null; daily: DailyCount; now?: () => number; readBoard?: () => BoardSnapshot | null }) {
    const { answer, daily, now = Date.now, readBoard = () => null } = options;
    this.#readBoard = readBoard;
    this.#answer = answer;
    this.#daily = daily;
    this.#now = now;
  }

  async say(visitorId: string, message: string, fresh: boolean): Promise<Reply> {
    const now = this.#now();
    const visitor = this.#visitor(visitorId, now);
    if (visitor.waiting) return { text: "One at a time. I'm still answering your last one, and I'm giving it more thought than you did.", stock: true, over: false };

    visitor.sentAt = visitor.sentAt.filter((at) => now - at < LIMITS.visitorWindowMs);
    if (visitor.sentAt.length >= LIMITS.perVisitor) {
      return { text: "You've had quite enough of my time. Sit on the plastic chair and try again in ten minutes. Not that plastic chair.", stock: true, over: false };
    }
    visitor.sentAt.push(now);

    if (fresh || visitor.lines.length >= LIMITS.conversationMessages) visitor.lines = [];
    visitor.lines.push({ role: "user", content: message });
    visitor.waiting = true;
    try {
      const answer = await this.#ask(visitor.lines, now);
      const text = answer ?? stockReply(message, visitor.lines.length, this.#readBoard());
      visitor.lines.push({ role: "assistant", content: text });
      return { text, stock: answer === null, over: visitor.lines.length >= LIMITS.conversationMessages };
    } finally {
      visitor.waiting = false;
    }
  }

  async #ask(lines: Line[], now: number): Promise<string | null> {
    if (!this.#answer) return null;
    const day = new Date(now).toISOString().slice(0, 10);
    try {
      const used = this.#daily.read(day);
      if (used >= LIMITS.perDay) return null;
      // Counted before asking, so a crash or a burst can't overspend.
      this.#daily.write(day, used + 1);
      return await this.#answer([...lines]);
    } catch (error) {
      console.error("Visiting Hours: no answer from Claude.", (error as Error).name);
      return null;
    }
  }

  #visitor(id: string, now: number): Visitor {
    let visitor = this.#visitors.get(id);
    if (!visitor) {
      if (this.#visitors.size >= LIMITS.visitors) this.#makeRoom(now);
      visitor = { lines: [], sentAt: [], seenAt: now, waiting: false };
    }
    visitor.seenAt = now;
    // Moved to the back, so the front is always whoever has been quiet the longest.
    this.#visitors.delete(id);
    this.#visitors.set(id, visitor);
    return visitor;
  }

  #makeRoom(now: number): void {
    for (const [id, { seenAt }] of this.#visitors) {
      if (this.#visitors.size < LIMITS.visitors || now - seenAt < LIMITS.idleMs) break;
      this.#visitors.delete(id);
    }
    if (this.#visitors.size >= LIMITS.visitors) this.#visitors.delete(this.#visitors.keys().next().value!);
  }
}

export const newVisitorId = (): string => randomUUID();
