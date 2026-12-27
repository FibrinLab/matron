import type Anthropic from "@anthropic-ai/sdk";
import type { TheatreClient } from "@matron/theatre";
import type { Config } from "./config.ts";
import type { GitHub } from "./github.ts";
import { gatewayRefusesMerge } from "./safety-check.ts";
import type { Settings } from "./settings.ts";

export interface CheckResult {
  name: string;
  problem: string | null;
}

interface Connections {
  config: Config;
  settings: Settings;
  gateway: { baseUrl: string; fetch?: typeof fetch };
  github: GitHub;
  claude: Anthropic;
  theatre: TheatreClient;
}

/** Tries everything a round depends on. It only reads, apart from one merge that has to be refused. */
export async function checkConnections({ config, settings, gateway, github, claude, theatre }: Connections): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const check = async (name: string, attempt: () => Promise<unknown>) => {
    try {
      await attempt();
      results.push({ name, problem: null });
    } catch (error) {
      results.push({ name, problem: (error as Error).message.slice(0, 300) });
    }
  };

  for (const { repo, defaultBranch } of config.patients) {
    await check(`the gateway refuses to merge in ${repo}`, async () => {
      const merge = await gatewayRefusesMerge(repo, gateway);
      if (!merge.refused) throw new Error(merge.detail);
    });
    await check(`${repo} can be read, query strings included`, async () => {
      await github.headCommit(repo, defaultBranch);
      await github.openIssues(repo);
      await github.pulls(repo, "open");
      await github.completedRuns(repo, defaultBranch);
    });
  }
  // Free, and it proves the key works and the model name is right.
  for (const model of new Set(Object.values(config.models))) {
    await check(`Claude answers for ${model}`, () => claude.messages.countTokens({ model, messages: [{ role: "user", content: "hello" }] }));
  }
  await check(`${theatre.host.name} is clean and idle`, async () => {
    const health = await theatre.health();
    if (health.contaminated || health.admission || health.state !== "idle") throw new Error("somebody is still in there");
  });
  if (settings.boardIntake !== null) {
    await check("the board can be reached", async () => {
      // An empty board is refused, which shows the intake is there without changing it.
      const response = await fetch(`${settings.boardIntake}/board`, { method: "POST", body: "{}", signal: AbortSignal.timeout(30_000) });
      if (response.status !== 400) throw new Error(`expected 400, but the answer was ${response.status}`);
    });
  }
  return results;
}
