// The three demo patients, and the treatments that stand in for Claude's.
import { join } from "node:path";
import { readFolder } from "../read-folder.ts";
import type { FakeGitHub } from "./fake-github.ts";
import type { ScriptedPlanner } from "./scripted-planner.ts";

export const DEMO_PATIENTS = ["patient-tinsel", "patient-pudding", "patient-sprout"];

/** Puts the patients on a fake GitHub. Two of them have failed their builds three times this week. */
export function seedDemo(fake: FakeGitHub, owner: string, patientsDir: string): string[] {
  return DEMO_PATIENTS.map((name) => {
    const conclusion = name === "patient-tinsel" ? "success" : "failure";
    fake.addRepo(`${owner}/${name}`, readFolder(join(patientsDir, name)), [
      { conclusion: "success", daysAgo: 4 },
      { conclusion, daysAgo: 2 },
      { conclusion, daysAgo: 1 },
      { conclusion, daysAgo: 0.2 },
    ]);
    return `${owner}/${name}`;
  });
}

export const DEMO_SCRIPT = (owner: string): ConstructorParameters<typeof ScriptedPlanner>[0] => ({
  [`${owner}/patient-pudding`]: [
    {
      decision: "treat",
      diagnosis: "VAT is always rounded down, so amounts that should round up come out a penny short.",
      edits: [{ path: "src/vat.ts", find: "Math.floor", replace: "Math.round" }],
      newFiles: [],
      prTitle: "Round VAT to the nearest penny",
      prSummary: "VAT was rounded down. It is now rounded to the nearest penny.",
    },
  ],
  [`${owner}/patient-sprout`]: [
    {
      decision: "treat",
      diagnosis: "Sprouts are rounded down, so the last guest goes short.",
      edits: [{ path: "src/sprouts.ts", find: "Math.floor", replace: "Math.ceil" }],
      newFiles: [],
      prTitle: "Make sure nobody goes short of sprouts",
      prSummary: "Rounds up, so every plate has enough.",
    },
    {
      decision: "refer",
      diagnosis: "The kitchen test wants 4 sprouts and the shopping test wants 3, for the same plates. They can't both be right.",
    },
  ],
});
