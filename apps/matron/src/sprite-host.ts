import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import type { ForkingHost, TheatreHost } from "@matron/shared";

const COMMAND_TIMEOUT_MS = 60_000;

type Run = (command: string, args: string[]) => Promise<unknown>;
const execute: Run = (command, args) => promisify(execFile)(command, args, { timeout: COMMAND_TIMEOUT_MS });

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

  /** `cleanCheckpoint` was taken when theatre was deployed. */
  constructor(name: string, cleanCheckpoint: string, run: Run = execute) {
    this.name = name;
    this.#ids = new Map([["clean", cleanCheckpoint]]);
    this.#run = run;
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
    await this.#sprite("fork", id, name);
    return new SpriteTheatreHost(name, id, this.#run);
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

  async #sprite(action: "checkpoint" | "restore" | "fork", ...rest: string[]): Promise<void> {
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
