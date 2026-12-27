import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Config } from "../../matron/src/config.ts";
import { type Inspection, inspectRepo } from "./inspect.ts";
import { CONFIG_FILE, DEPLOY_FILE, createWard } from "./ward-folder.ts";

const REPO = /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/;

/** Accepts `owner/name` or a GitHub address. */
export function parseRepos(input: string[]): string[] {
  const repos = input.flatMap((entry) => entry.split(/[\s,]+/)).filter(Boolean).map((entry) => {
    const repo = REPO.exec(entry)?.[1];
    if (!repo) throw new Error(`"${entry}" isn't a GitHub repo. Use owner/name.`);
    return repo;
  });
  return [...new Map(repos.map((repo) => [repo.toLowerCase(), repo])).values()];
}

export function wardConfig(admitted: Inspection[], owner: string, timezone: string): Config {
  return Config.parse({
    timezone,
    operationsPerRound: 2,
    tokensPerRound: 200_000,
    models: { treatment: "claude-sonnet-5-6", voice: "claude-haiku-5-5" },
    theatres: ["theatre-1"],
    owner,
    patients: admitted.map(({ repo, defaultBranch, ciWorkflow }, index) => ({ bed: index + 1, repo, defaultBranch, ciWorkflow, status: "active", public: true })),
  });
}

export interface InitOptions {
  dir: string;
  repos: string[];
  org: string | undefined;
}

export async function init(options: InitOptions): Promise<void> {
  const ask = async (question: string, flag: string): Promise<string> => {
    if (!process.stdin.isTTY) throw new Error(`Add ${flag}. There's nobody here to ask.`);
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const answer = (await terminal.question(`${question}\n> `)).trim();
      if (!answer) throw new Error("I can't admit a blank. Start again when you're ready.");
      return answer;
    } finally {
      terminal.close();
    }
  };
  const repos = parseRepos(options.repos.length > 0 ? options.repos : [await ask("Which public GitHub repos should Matron look after? (owner/name, separated by spaces)", "--repo owner/name")]);
  if (repos.length === 0) throw new Error("A ward needs at least one patient.");
  const org = options.org ?? (await ask("Which Fly.io organisation should she live in? (its slug, from `fly orgs list`)", "--org your-fly-org"));

  const admitted: Inspection[] = [];
  for (const repo of repos) {
    const inspection = await inspectRepo(repo, process.env.GITHUB_TOKEN);
    if (inspection.refused) throw new Error(`I can't admit ${repo}: ${inspection.refused} Nothing was written.`);
    admitted.push(inspection);
    console.log(`Bed ${admitted.length}: ${repo}${inspection.warnings.length === 0 ? ", fit for treatment" : ""}`);
    for (const warning of inspection.warnings) console.log(`  - ${warning}`);
  }

  const dir = resolve(options.dir);
  mkdirSync(dir, { recursive: true });
  createWard({
    dir,
    config: wardConfig(admitted, admitted[0]!.repo.split("/")[0]!, Intl.DateTimeFormat().resolvedOptions().timeZone),
    deployment: { org, gateways: { github: null, claude: null, visitors: null } },
  });
  console.log(`\nWrote ${CONFIG_FILE} and ${DEPLOY_FILE} in ${dir}.\nNext: "matron doctor" there, then "matron deploy --dry-run" to see what it would do.`);
}
