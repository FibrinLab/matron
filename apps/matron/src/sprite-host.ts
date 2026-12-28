import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import type { ForkingHost, TheatreHost } from "@matron/shared";

const COMMAND_TIMEOUT_MS = 60_000;

type Run = (command: string, args: string[]) => Promise<unknown>;
const execute: Run = (command, args) => promisify(execFile)(command, args, { timeout: COMMAND_TIMEOUT_MS });

/** The platform's own door into this Sprite. `sprite-env` goes through it too, but has no command for a copy (docs/PROBES.md, P11). */
const PLATFORM_SOCKET = "/.sprite/api.sock";
/** Three copies are asked for at once, and the platform may want them one at a time. */
const BUSY = new Set([409, 429, 503]);
const BUSY_TRIES = 6;

type Ask = (path: string, body: object) => Promise<{ status: number; text: string }>;
const askPlatform: Ask = (path, body) =>
  new Promise((resolve, reject) => {
    const asked = request(
      { socketPath: PLATFORM_SOCKET, path, method: "POST", headers: { "content-type": "application/json" }, timeout: COMMAND_TIMEOUT_MS },
      (response) => {
        let text = "";
        response.setEncoding("utf8").on("data", (chunk: string) => (text += chunk));
        response.on("end", () => resolve({ status: response.statusCode ?? 0, text }));
        response.on("error", reject);
      },
    );
    asked.on("timeout", () => asked.destroy(new Error("it didn't answer in time")));
    asked.on("error", reject);
    asked.end(JSON.stringify(body));
  });

/**
 * Theatre on its own Sprite. Matron asks the platform to checkpoint and
 * restore it, and the platform checks her service grant each time. There is
 * no token here (docs/PROBES.md, P1).
 */
export class SpriteTheatreHost implements ForkingHost {
  readonly name: string;
  /** Checkpoint IDs can't be used twice, so each of Matron's names points at the latest real one. */
  readonly #ids: Map<string, string>;
  readonly #run: Run;
  readonly #ask: Ask;
  readonly #busyMs: number;

  /** `cleanCheckpoint` was taken when theatre was deployed. */
  constructor(name: string, cleanCheckpoint: string, run: Run = execute, ask: Ask = askPlatform, busyMs = 1_000) {
    this.name = name;
    this.#ids = new Map([["clean", cleanCheckpoint]]);
    this.#run = run;
    this.#ask = ask;
    this.#busyMs = busyMs;
  }

  url(): string {
    return `http://theatre--${this.name}.sprite.internal`;
  }

  async checkpoint(name: string): Promise<void> {
    const id = `${name}-${randomUUID().slice(0, 13)}`;
    await this.#sprite("checkpoint", id);
    this.#ids.set(name, id);
  }

  async restore(name: string): Promise<void> {
    const id = this.#ids.get(name);
    if (!id) throw new Error(`There is no checkpoint called ${name}`);
    await this.#sprite("restore", id);
  }

  /** A copy starts with this Sprite's files, services, labels and network policy, so the same grants cover it. */
  async fork(checkpoint: string, name: string): Promise<TheatreHost> {
    const id = this.#ids.get(checkpoint);
    if (!id) throw new Error(`There is no checkpoint called ${checkpoint}`);
    for (let tries = 1; ; tries++) {
      const { status, text } = await this.#ask(`/v1/sprites/${this.name}/control/fork`, { id, new_sprite_name: name });
      if (status >= 200 && status < 300) return new SpriteTheatreHost(name, id, this.#run, this.#ask, this.#busyMs);
      if (!BUSY.has(status) || tries === BUSY_TRIES) throw new Error(`The platform wouldn't copy ${this.name}: ${status} ${text.trim().slice(0, 300)}`);
      await pause(this.#busyMs * tries);
    }
  }

  async discard(name: string): Promise<void> {
    // Her grant to destroy covers every Sprite with theatre's label, this one included. This line is what protects it.
    if (!name.startsWith(`${this.name}-`)) throw new Error(`${name} isn't a copy of ${this.name}`);
    try {
      await this.#run("sprite-env", ["sprite", "destroy", name]);
    } catch (error) {
      const why = reasonFor(error);
      if (!/not.found/i.test(why)) throw new Error(`The platform wouldn't destroy ${name}: ${why}`);
    }
  }

  async #sprite(action: "checkpoint" | "restore", ...rest: string[]): Promise<void> {
    try {
      await this.#run("sprite-env", ["sprite", action, this.name, ...rest]);
    } catch (error) {
      throw new Error(`The platform wouldn't ${action} ${this.name}: ${reasonFor(error)}`);
    }
  }
}

function reasonFor(error: unknown): string {
  const { stderr, message } = error as Error & { stderr?: string };
  return (stderr?.trim() || message).slice(0, 300);
}
