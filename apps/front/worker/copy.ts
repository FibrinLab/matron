// A copy of something Reception said. Visitors look at the copy, so a crowd of them doesn't keep a Sprite awake.

/** Survives between visits. */
export interface Shelf {
  get(key: string): unknown;
  put(key: string, value: unknown): void;
}

export const TIMING = {
  /** How long somebody waits for news when there's an older copy to show. A sleeping Sprite takes longer, and the page asks again anyway. */
  patienceMs: 800,
  /** After a failure, everyone gets the old copy for a while. */
  retryMs: 5_000,
} as const;

export class Copy<T> {
  readonly #key: string;
  readonly #shelf: Shelf;
  readonly #ask: () => Promise<T>;
  readonly #freshMs: (value: T) => number;
  readonly #now: () => number;
  readonly #patienceMs: number;
  #asking: Promise<T | null> | null = null;
  #notBefore = 0;
  /** Goes up whenever the copy is replaced, so an answer that was already on its way can't undo a newer one. */
  #edition = 0;

  constructor(options: { key: string; shelf: Shelf; ask: () => Promise<T>; freshMs: (value: T) => number; now?: () => number; patienceMs?: number }) {
    this.#key = options.key;
    this.#shelf = options.shelf;
    this.#ask = options.ask;
    this.#freshMs = options.freshMs;
    this.#now = options.now ?? Date.now;
    this.#patienceMs = options.patienceMs ?? TIMING.patienceMs;
  }

  keep(value: T): void {
    this.#edition++;
    this.#shelf.put(this.#key, { value, at: this.#now() });
  }

  /** The newest copy that can be had soon. Null if there has never been one. */
  async look(): Promise<T | null> {
    const kept = this.#shelf.get(this.#key) as { value: T; at: number } | undefined;
    const now = this.#now();
    if (kept && now - kept.at < this.#freshMs(kept.value)) return kept.value;
    if (now < this.#notBefore) return kept?.value ?? null;
    // Everybody who's waiting waits for the same answer.
    this.#asking ??= this.#refresh().finally(() => (this.#asking = null));
    if (!kept) return this.#asking;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bored = new Promise<T>((resolve) => (timer = setTimeout(() => resolve(kept.value), this.#patienceMs)));
    return Promise.race([this.#asking, bored]).finally(() => clearTimeout(timer));
  }

  async #refresh(): Promise<T | null> {
    const edition = this.#edition;
    try {
      const value = await this.#ask();
      if (edition === this.#edition) this.keep(value);
    } catch (error) {
      console.error(`No news for ${this.#key}.`, (error as Error).message);
      this.#notBefore = this.#now() + TIMING.retryMs;
    }
    return (this.#shelf.get(this.#key) as { value: T } | undefined)?.value ?? null;
  }
}
