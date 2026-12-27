import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { inspectRepo } from "./inspect.ts";
import { CONFIG_FILE, readWard } from "./ward-folder.ts";

const MIN_FLY = [0, 5, 42];

export function newEnough(version: string): boolean {
  const parts = /(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);
  if (!parts) return false;
  const difference = parts.map((part, index) => part - MIN_FLY[index]!).find((part) => part !== 0);
  return difference === undefined || difference > 0;
}

/** Checks everything that can be checked from here. Changes nothing. Returns whether the ward could be deployed. */
export async function doctor(dir: string): Promise<boolean> {
  let healthy = true;
  const say = (state: "ok" | "todo" | "FAIL", text: string) => {
    if (state === "FAIL") healthy = false;
    console.log(`${state.padEnd(5)} ${text}`);
  };
  const fly = (...args: string[]) => spawnSync(process.env.FLY ?? "fly", args, { encoding: "utf8", timeout: 30_000 });

  const version = fly("version");
  if (version.error) say("FAIL", "fly isn't installed. See https://fly.io/docs/flyctl/install/");
  else if (!newEnough(version.stdout)) say("FAIL", `fly is too old. It needs ${MIN_FLY.join(".")} or later: fly version upgrade`);
  else {
    say("ok", "fly is installed");
    if (fly("auth", "whoami").status === 0) say("ok", "fly is logged in");
    else say("FAIL", "fly isn't logged in. Run: fly auth login");
  }

  if (!existsSync(join(dir, CONFIG_FILE))) {
    say("FAIL", `there's no ward in ${dir}. Run: matron init`);
    return healthy;
  }
  const { config, deployment } = readWard(dir);
  say("ok", `the ward has ${config.patients.length} patient${config.patients.length === 1 ? "" : "s"}, in the ${deployment.org} organisation`);
  for (const { repo, defaultBranch, ciWorkflow } of config.patients) {
    try {
      const { refused, warnings, defaultBranch: actual } = await inspectRepo(repo, process.env.GITHUB_TOKEN);
      if (refused) say("FAIL", `${repo}: ${refused}`);
      else if (actual !== defaultBranch) say("FAIL", `${repo}: its default branch is ${actual}, not ${defaultBranch}`);
      else if (warnings.length === 0) say("ok", `${repo} is fit for treatment, watching ${ciWorkflow}`);
      else for (const warning of warnings) say("todo", `${repo}: ${warning}`);
    } catch (error) {
      say("FAIL", `${repo}: ${(error as Error).message}`);
    }
  }
  const { github, claude, visitors } = deployment.gateways;
  say(github ? "ok" : "todo", github ? "the GitHub connector is set" : "no GitHub connector yet. Deploy once first, then see docs/INSTALL.md");
  say(claude ? "ok" : "todo", claude ? "the Claude connector is set" : "no Claude connector yet. Deploy once first, then see docs/INSTALL.md");
  say(visitors ? "ok" : "todo", visitors ? "the visitors' Claude connector is set" : "no visitors' Claude connector, so the board's chat uses stock replies. That's optional");
  return healthy;
}
