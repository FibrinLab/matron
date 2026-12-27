import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { TheatreHost } from "@matron/shared";

/**
 * Stands in for a Sprite on a laptop. A checkpoint is a copy of theatre's
 * folder, and a restore really does kill the process, put the folder back and
 * start a new one. There is no sandbox, so it only ever runs the demo patients.
 */
export class LocalTheatreHost implements TheatreHost {
  readonly name: string;
  readonly #disk: string;
  readonly #checkpoints: string;
  readonly #entry: string;
  readonly #env: Record<string, string>;
  #process: ChildProcess | null = null;
  #port = 0;

  /** `env` adds to theatre's settings, so the tests can switch the sandbox on. `entry` is theatre's program, for when it has been bundled. */
  constructor(name: string, dir: string, env: Record<string, string> = {}, entry = fileURLToPath(new URL("./main.ts", import.meta.url))) {
    this.name = name;
    this.#disk = join(dir, "disk");
    this.#checkpoints = join(dir, "checkpoints");
    this.#entry = entry;
    this.#env = env;
  }

  /** Starts theatre on an empty disk and takes the `clean` checkpoint. */
  async open(): Promise<void> {
    await this.kill();
    rmSync(this.#disk, { recursive: true, force: true });
    rmSync(this.#checkpoints, { recursive: true, force: true });
    mkdirSync(this.#disk, { recursive: true });
    await this.#start();
    await this.checkpoint("clean");
  }

  url(): string {
    return `http://127.0.0.1:${this.#port}`;
  }

  async checkpoint(name: string): Promise<void> {
    const to = join(this.#checkpoints, name);
    rmSync(to, { recursive: true, force: true });
    cpSync(this.#disk, to, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
  }

  async restore(name: string): Promise<void> {
    const from = join(this.#checkpoints, name);
    if (!existsSync(from)) throw new Error(`There is no checkpoint called ${name}`);
    await this.kill();
    rmSync(this.#disk, { recursive: true, force: true });
    cpSync(from, this.#disk, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
    await this.#start();
  }

  /** Stops theatre without restoring anything. */
  async kill(): Promise<void> {
    const child = this.#process;
    this.#process = null;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const gone = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    await gone;
  }

  async #start(): Promise<void> {
    const child = spawn(process.execPath, [this.#entry], {
      env: { PATH: process.env.PATH ?? "", THEATRE_ROOT: this.#disk, PORT: "0", ...this.#env },
      stdio: ["ignore", "pipe", "inherit"],
    });
    this.#process = child;
    // Ctrl+C ends this program without waiting for anyone, and theatre mustn't be left running.
    const stop = () => child.kill("SIGTERM");
    process.once("exit", stop);
    child.once("exit", () => process.off("exit", stop));
    this.#port = await new Promise<number>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => reject(new Error(`Theatre stopped while starting, with exit code ${code}`)));
      createInterface({ input: child.stdout! }).on("line", (line) => {
        const port = /listening on (\d+)/.exec(line)?.[1];
        if (port) resolve(Number(port));
      });
    });
  }
}
