// The public API. Everything it can ask of Reception is written here, and nothing is passed on that isn't on the list.
import type { BoardSnapshot } from "@matron/shared";
import { Copy, type Shelf } from "./copy.ts";
import { Board, DrillAnswer, type ReceptionAddress, TrioAnswer, askReception, visitorFrom } from "./reception.ts";

const MINUTE_MS = 60_000;
export const FRESH = {
  /** Often enough to watch a round. */
  roundMs: 4_000,
  /** Reception falls asleep after a minute alone. Asking more often than this would keep her up, and she's paid by the hour. */
  quietMs: 5 * MINUTE_MS,
  drillMs: 700,
} as const;

/** What visitors see without anybody on Fly.io being woken. There's one of these for the whole site. */
export class Desk {
  readonly #shelf: Shelf;
  readonly #board: Copy<BoardSnapshot | null>;
  readonly #drill: Copy<DrillAnswer>;
  readonly #trio: Copy<TrioAnswer>;

  constructor(shelf: Shelf, reception: ReceptionAddress, options: { fetch?: typeof fetch; now?: () => number; patienceMs?: number } = {}) {
    const { fetch: fetcher, ...timing } = options;
    const get = async (path: string) => {
      const { status, value } = await askReception(reception, path, undefined, fetcher);
      if (status !== 200) throw new Error(`Reception answered ${status}`);
      return value;
    };
    this.#shelf = shelf;
    this.#board = new Copy({
      key: "board",
      shelf,
      ask: async () => Board.parse(await get("/api/board")),
      freshMs: (board) => (board?.round?.status === "running" ? FRESH.roundMs : FRESH.quietMs),
      ...timing,
    });
    const watched = ({ state, report }: DrillAnswer | TrioAnswer) => (state === "unreachable" ? 0 : report?.busy ? FRESH.drillMs : FRESH.quietMs);
    this.#drill = new Copy({ key: "drill", shelf, ask: async () => DrillAnswer.parse(await get("/api/drill")), freshMs: watched, ...timing });
    this.#trio = new Copy({ key: "theatres", shelf, ask: async () => TrioAnswer.parse(await get("/api/theatres")), freshMs: watched, ...timing });
  }

  board(): Promise<BoardSnapshot | null> {
    return this.#board.look();
  }

  async drill(): Promise<DrillAnswer> {
    return (await this.#drill.look()) ?? { state: "unreachable", report: null };
  }

  /** Every drill starts through here, so this copy is always the latest. */
  drillStarted({ state, report }: DrillAnswer): void {
    // One visitor's refusal isn't news for anybody else.
    if (state === "open" && report) this.#drill.keep({ state, report: { ...report, refusal: null } });
  }

  async trio(): Promise<TrioAnswer> {
    return (await this.#trio.look()) ?? { state: "unreachable", report: null };
  }

  trioStarted({ state, report }: TrioAnswer): void {
    if (state === "open" && report) this.#trio.keep({ state, report: { ...report, refusal: null } });
  }

  countVisitor(): number {
    const visitor = (Number(this.#shelf.get("visitors")) || 0) + 1;
    this.#shelf.put("visitors", visitor);
    return visitor;
  }
}

export interface Limit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
export interface Counter {
  board(): Promise<BoardSnapshot | null>;
  drill(): Promise<DrillAnswer>;
  drillStarted(answer: DrillAnswer): Promise<void>;
  trio(): Promise<TrioAnswer>;
  trioStarted(answer: TrioAnswer): Promise<void>;
  countVisitor(): Promise<number>;
}
export interface ApiOptions extends ReceptionAddress {
  desk: Counter;
  /** For anything that reaches a Sprite. */
  asking: Limit;
  looking: Limit;
  fetch?: typeof fetch;
}

/** What Reception accepts, in bytes. She checks it all again herself. */
const ERRANDS: Record<string, number> = { "/api/drill": 200, "/api/theatres": 100, "/api/visit": 4096, "/api/drug-cupboard": 100 };

const say = (status: number, value: unknown, headers: Record<string, string> = {}) =>
  Response.json(value, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers } });

export async function answer(request: Request, options: ApiOptions): Promise<Response> {
  const { pathname } = new URL(request.url);
  const { desk } = options;
  const visitor = visitorFrom(request.headers.get("cf-connecting-ip"));
  const maxBytes = Object.hasOwn(ERRANDS, pathname) ? ERRANDS[pathname] : undefined;

  if (request.method === "GET" && ["/api/board", "/api/drill", "/api/theatres"].includes(pathname)) {
    if (!(await options.looking.limit({ key: visitor })).success) return say(429, { error: "Stop staring" });
    if (pathname === "/api/drill") return say(200, await desk.drill());
    if (pathname === "/api/theatres") return say(200, await desk.trio());
    const board = await desk.board();
    const etag = `W/"${board?.updatedAt ?? "empty"}"`;
    const headers = { etag, "cache-control": "no-cache" };
    return request.headers.get("if-none-match") === etag ? new Response(null, { status: 304, headers }) : say(200, board, headers);
  }

  if (request.method !== "POST" || (pathname !== "/api/arrive" && maxBytes === undefined)) return say(404, { error: "No such ward" });
  const body = await readOwn(request, maxBytes ?? 100);
  if (body === null) return say(400, { error: "Staff only" });

  if (pathname === "/api/arrive") {
    if (!(await options.looking.limit({ key: visitor })).success) return say(429, { error: "You've arrived quite enough" });
    const [board, number] = await Promise.all([desk.board(), desk.countVisitor()]);
    return say(200, { board, visitor: number });
  }

  if (!(await options.asking.limit({ key: visitor })).success) return say(429, { error: "One at a time" });
  try {
    const { status, value } = await askReception(options, pathname, { visitor, body }, options.fetch);
    if (pathname === "/api/drill" && status === 200) await desk.drillStarted(DrillAnswer.parse(value));
    if (pathname === "/api/theatres" && status === 200) await desk.trioStarted(TrioAnswer.parse(value));
    // A server's own trouble isn't for visitors to read.
    return status < 500 ? say(status, value) : say(502, { error: "Reception isn't answering" });
  } catch (error) {
    console.error("Reception can't be reached.", (error as Error).message);
    return say(502, { error: "Reception isn't answering" });
  }
}

/** A small JSON body from our own page, checked before it can wake anybody. */
async function readOwn(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return null;
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return null;
  if (Number(request.headers.get("content-length") ?? Infinity) > maxBytes) return null;
  const body = await request.text();
  try {
    JSON.parse(body);
    return body;
  } catch {
    return null;
  }
}
