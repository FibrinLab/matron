import type { BoardSnapshot } from "@matron/shared";

/** Sends the board a new snapshot at every change of state. The board being down never stops a round. */
export class BoardFeed {
  #isRestoring = false;
  readonly #push: ((restoring: boolean) => Promise<void>) | null;

  /** With nothing to push to, it does nothing. */
  constructor(push: ((restoring: boolean) => Promise<void>) | null = null) {
    this.#push = push;
  }

  async changed(): Promise<void> {
    await this.#push?.(this.#isRestoring).catch(() => {});
  }

  /** Turns the theatre light to RESTORING and back. */
  restoring(now: boolean): Promise<void> {
    this.#isRestoring = now;
    return this.changed();
  }
}

export async function postSnapshot(intakeUrl: string, snapshot: BoardSnapshot): Promise<void> {
  const response = await fetch(`${intakeUrl}/board`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(snapshot),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`The board answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
}
