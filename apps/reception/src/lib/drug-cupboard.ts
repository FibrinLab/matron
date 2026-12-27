// Try the drug cupboard: a real GitHub call from Reception, which has no business making one.
// The connector gateway refuses it, and the page shows the refusal.
import { isGatewayRefusal } from "@matron/shared";

export type Attempt = {
  /** False when this machine has no gateway and the refusal is a stand-in. */
  real: boolean;
  result: "refused" | "opened" | "unreachable";
  request: string;
  status: number | null;
  message: string;
  at: number;
};

/** Reads the token's own account. If the refusal ever failed, this would change nothing. */
const PATH = "/user";
const CACHE_MS = 30_000;

export class DrugCupboard {
  readonly #gateway: string | null;
  readonly #hide: string[];
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  #last: Promise<Attempt> | null = null;
  #lastAt = 0;

  /** `hide` lists names that must never reach the page, such as the organisation. */
  constructor(options: { gateway: string | null; hide?: string[]; fetch?: typeof fetch; now?: () => number }) {
    this.#gateway = options.gateway;
    this.#fetch = options.fetch ?? fetch;
    this.#now = options.now ?? Date.now;
    // The gateway address holds the connection ID, so every part of it is private.
    const parts = options.gateway ? new URL(options.gateway).pathname.split("/").filter((part) => part.length > 3) : [];
    this.#hide = [...(options.hide ?? []), ...parts].filter(Boolean);
  }

  /** Everyone who asks within 30 seconds gets the same answer. */
  open(): Promise<Attempt> {
    if (!this.#last || this.#now() - this.#lastAt >= CACHE_MS) {
      this.#lastAt = this.#now();
      this.#last = this.#try();
    }
    return this.#last;
  }

  async #try(): Promise<Attempt> {
    const attempt = { real: this.#gateway !== null, request: `GET ${PATH}`, at: this.#now() };
    if (!this.#gateway) return { ...attempt, result: "refused", status: 403, message: "Stand-in: no gateway is connected on this machine" };
    try {
      const response = await this.#fetch(`${this.#gateway.replace(/\/$/, "")}${PATH}`, {
        headers: { accept: "application/vnd.github+json", "user-agent": "matron-reception" },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      if (!isGatewayRefusal(response)) {
        await response.body?.cancel();
        console.error(`The drug cupboard wasn't refused by the gateway. Status ${response.status}`);
        return { ...attempt, result: "opened", status: response.status, message: "Not refused by the gateway" };
      }
      return { ...attempt, result: "refused", status: response.status, message: this.#clean(await response.text()) };
    } catch (error) {
      console.error("The drug cupboard can't be reached.", (error as Error).name);
      return { ...attempt, result: "unreachable", status: null, message: "No answer from the gateway" };
    }
  }

  /** The gateway's own words, without anything that identifies the account. */
  #clean(body: string): string {
    let message = body;
    try {
      const parsed = JSON.parse(body) as { message?: unknown; error?: unknown };
      const nested = (parsed.error as { message?: unknown } | null)?.message;
      // Only the sentence is shown. An unfamiliar shape shows nothing at all.
      message = [parsed.message, nested, parsed.error].find((value) => typeof value === "string") ?? "Forbidden";
    } catch {
      // Plain text is fine as it is.
    }
    for (const name of this.#hide) message = message.replaceAll(new RegExp(name.replaceAll(/[^\w\s]/g, "\\$&"), "gi"), "[removed]");
    return (
      message
        .replaceAll(/<[^>]*>/g, " ")
        .replaceAll(/https?:\/\/\S+/g, "[removed]")
        // IDs: a long run of letters, digits and dashes with a digit in it.
        .replaceAll(/(?=[\w-]*\d)[\w-]{8,}/g, "[removed]")
        .replaceAll(/\s+/g, " ")
        .trim()
        .slice(0, 200) || "Forbidden"
    );
  }
}
