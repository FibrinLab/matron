// Asks Claude for three different treatments at once, and turns each into a patch that's fit to try.
import { APPROACHES, LETTERS, type Letter, type RepoFile, buildPatch } from "@matron/shared";
import { type CaseNotes, type Plan, type Planner, writePlanRequest } from "./planning.ts";
import type { Case } from "./three-theatres.ts";

export interface Opinion {
  letter: Letter;
  plan: Plan;
  /** Null if it can't go to theatre, and `why` says why not. */
  case: Case | null;
  why: string | null;
}

export async function askThree(planner: Planner, notes: CaseNotes, source: RepoFile[], attempt: number, failedHashes: ReadonlySet<string>): Promise<Opinion[]> {
  const plans = await Promise.all(LETTERS.map((letter) => planner.plan(writePlanRequest(notes, attempt + LETTERS.indexOf(letter), letter))));
  const seen = new Map<string, Letter>();
  return LETTERS.map((letter, index): Opinion => {
    const plan = plans[index]!;
    const refuse = (why: string): Opinion => ({ letter, plan, case: null, why });
    if (plan.decision === "refer") return refuse("Claude referred this to a person");
    if (plan.decision === "none") return refuse(plan.reason);
    const built = buildPatch(source, plan, failedHashes);
    if (!built.ok) return refuse(`The patch was rejected: ${built.reasons.join("; ")}`);
    const twin = seen.get(built.patch.hash);
    if (twin) return refuse(`This is the same change as Theatre ${twin}'s`);
    seen.set(built.patch.hash, letter);
    return { letter, plan, case: { letter, patch: built.patch }, why: null };
  });
}

export const inTheatre = (letter: Letter): string => `Theatre ${letter}, "${APPROACHES[letter].name}"`;
