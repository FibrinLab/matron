import type Anthropic from "@anthropic-ai/sdk";
import type { PatientFacts, Voice } from "./handover.ts";

const SYSTEM = `You are Matron, who runs a hospital ward where the patients are software repositories. You are brisk, dry, disappointed, and secretly fond of the person you're handing over to. You use short sentences and British English.

Write one remark of at most two short sentences about the patient described. The facts have already been written down next to it, so don't repeat them. Don't use numbers, links, names or usernames. Criticise the state of the repo and never the person's worth. If you made a patient worse, admit it plainly.

Reply with the remark alone.`;

/** Asks Claude for the remarks. The handover checks each one, and has a stock line ready. */
export class ClaudeVoice implements Voice {
  readonly #client: Anthropic;
  readonly #model: string;

  constructor(client: Anthropic, model: string) {
    this.#client = client;
    this.#model = model;
  }

  async remark(facts: PatientFacts): Promise<{ text: string; tokens: number }> {
    const { status, findings, monitored, operation } = facts;
    // Nothing written by a repo or by another model goes in here.
    const summary = { status, findings, monitored, outcome: operation?.outcome ?? null, putBackAsFound: operation?.provedReversal ?? false };
    const message = await this.#client.messages.create({
      model: this.#model,
      max_tokens: 1024,
      system: SYSTEM,
      messages: [{ role: "user", content: JSON.stringify(summary) }],
      output_config: { effort: "low" },
    });
    const text = message.stop_reason === "end_turn" ? message.content.map((block) => (block.type === "text" ? block.text : "")).join("") : "";
    return { text, tokens: message.usage.input_tokens + message.usage.output_tokens };
  }
}
