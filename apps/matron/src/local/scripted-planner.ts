import type { Plan, PlanRequest, Planner } from "../planning.ts";

type ScriptedPlan = Plan extends infer P ? (P extends unknown ? Omit<P, "tokens"> : never) : never;

/** Stands in for Claude in local mode and in tests. Nothing here is the model's own work. */
export class ScriptedPlanner implements Planner {
  readonly #script: Record<string, ScriptedPlan[]>;
  readonly requests: PlanRequest[] = [];

  /** One plan per attempt, for each repo. */
  constructor(script: Record<string, ScriptedPlan[]>) {
    this.#script = script;
  }

  async plan(request: PlanRequest): Promise<Plan> {
    this.requests.push(request);
    const plan = this.#script[request.repo]?.[request.attempt - 1];
    return plan ? ({ ...plan, tokens: 1000 } as Plan) : { decision: "none", reason: "The script has nothing for this", tokens: 0 };
  }
}
