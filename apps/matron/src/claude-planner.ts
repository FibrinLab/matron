import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { Plan, PlanRequest, Planner } from "./planning.ts";

const Proposal = z.strictObject({
  decision: z.enum(["treat", "refer"]),
  diagnosis: z.string(),
  edits: z.array(z.strictObject({ path: z.string(), find: z.string(), replace: z.string() })),
  newFiles: z.array(z.strictObject({ path: z.string(), content: z.string() })),
  prTitle: z.string(),
  prSummary: z.string(),
});

const MAX_TOKENS = 16_000;
const MAX_DIAGNOSIS = 600;

/** Asks Claude for a treatment. The client points at the connector gateway, which holds the key. */
export class ClaudePlanner implements Planner {
  readonly #client: Anthropic;
  readonly #model: string;

  constructor(client: Anthropic, model: string) {
    this.#client = client;
    this.#model = model;
  }

  async plan({ system, prompt }: PlanRequest): Promise<Plan> {
    const stream = this.#client.messages.stream({
      model: this.#model,
      max_tokens: MAX_TOKENS,
      system,
      messages: [{ role: "user", content: prompt }],
      output_config: { effort: "medium", format: zodOutputFormat(Proposal) },
    });
    let message: Anthropic.Message;
    try {
      message = await stream.finalMessage();
    } catch (error) {
      // An API error is a fault, and ends the admission. Output that can't be read is only a wasted attempt.
      if (error instanceof Anthropic.APIError) throw error;
      const usage = stream.currentMessage?.usage;
      return { decision: "none", reason: `Claude's answer couldn't be read: ${(error as Error).message}`, tokens: usage ? countTokens(usage) : 0 };
    }

    const tokens = countTokens(message.usage);
    if (message.stop_reason !== "end_turn") {
      return { decision: "none", reason: `Claude stopped early (${message.stop_reason})`, tokens };
    }
    const text = message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
    const parsed = Proposal.safeParse(parseJson(text));
    if (!parsed.success) return { decision: "none", reason: "Claude's answer didn't match the schema", tokens };

    const { decision, edits, newFiles, prTitle, prSummary } = parsed.data;
    const diagnosis = parsed.data.diagnosis.slice(0, MAX_DIAGNOSIS);
    return decision === "refer" ? { decision, diagnosis, tokens } : { decision, diagnosis, edits, newFiles, prTitle, prSummary, tokens };
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const countTokens = (usage: Anthropic.Usage): number =>
  usage.input_tokens + usage.output_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
