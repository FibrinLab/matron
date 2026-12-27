import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { dirname } from "node:path";

/** Where the workspace and the scratch folder appear inside the sandbox. */
const WORK = "/work";
const SCRATCH = "/tmp";

/**
 * Runs a patient's tests in bubblewrap, as a user of their own. Inside there
 * is no network, no theatre, no Sprite control socket and no `/proc`, which
 * Sprites won't let a sandbox mount (docs/PROBES.md, P6).
 */
export class Sandbox {
  readonly #user: string;

  constructor(user: string) {
    this.#user = user;
  }

  readonly scratch = SCRATCH;

  /** The command that runs `command` inside. The source is read-only, so tests can't rewrite what's being tested. */
  wrap(workspace: string, scratch: string, env: Record<string, string>, command: string[]): [string, string[]] {
    // Node may be installed outside /usr, and npm lives beside it.
    const node = dirname(dirname(realpathSync(process.execPath)));
    const args = ["-n", "-u", this.#user, "bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--clearenv"];
    for (const [name, value] of Object.entries({ ...env, PATH: `${node}/bin:/usr/bin`, HOME: SCRATCH, TMPDIR: SCRATCH })) {
      args.push("--setenv", name, value);
    }
    args.push("--ro-bind", "/usr", "/usr", "--symlink", "usr/bin", "/bin", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64");
    if (!node.startsWith("/usr/")) args.push("--ro-bind", node, node);
    args.push("--dev", "/dev", "--bind", scratch, SCRATCH, "--ro-bind", workspace, WORK, "--chdir", WORK, "--", ...command);
    return ["sudo", args];
  }

  /** Stops everything the patient is running. Theatre can't signal another user's processes itself. */
  kill(): void {
    spawnSync("sudo", ["-n", "pkill", "-KILL", "-u", this.#user]);
  }

  /** Removes a scratch folder. The patient's own folders in it can't be deleted by theatre's user. */
  remove(scratch: string): void {
    const { status, stderr, error } = spawnSync("sudo", ["-n", "rm", "-rf", "--one-file-system", "--", scratch], { encoding: "utf8" });
    if (status !== 0) throw new Error(`The scratch folder couldn't be removed: ${error?.message ?? stderr.trim()}`);
  }

  /** Fails early and plainly if tests couldn't be contained here. */
  check(): void {
    const [command, args] = this.wrap("/usr", "/tmp", {}, ["/usr/bin/true"]);
    const { status, stderr, error } = spawnSync(command, args, { encoding: "utf8" });
    if (status !== 0) throw new Error(`The sandbox doesn't work: ${error?.message ?? stderr.trim()}`);
  }
}
