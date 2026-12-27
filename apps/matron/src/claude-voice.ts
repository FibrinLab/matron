import type Anthropic from "@anthropic-ai/sdk";
import { MATRON } from "@matron/shared";
import type { PatientFacts, Voice } from "./handover.ts";

const SYSTEM = `${MATRON}

You are writing the morning handover for the owner of these repositories. Write one remark, of at most two short sentences, about the patient described. It goes under the facts, which have already been written down, so don't repeat them: say what you make of it.

Rules for the remark:
- Don't use digits, links, names or usernames, and don't state anything you weren't told. You may be fanciful about the ward and about yourself, but never about what happened to the code.
- "outcome" is what happened in theatre tonight. RECOVERED means you fixed it and left a pull request. REVERSED means your treatment didn't work or made things worse, and theatre was put back. REFERRED means it needs a person. NOT_REPRODUCED means it was well in theatre. ABANDONED means you had to stop. Null means there was no operation.
- If "madeItWorse" is true, begin by admitting that you made it worse.
- "lastPullRequest" is what the owner did with your last one.

These show the tone. Don't reuse them:
- Sitting up and asking for toast. Do try to look after this one.
- Nothing wrong with it. I checked twice, out of spite.
- Nobody has been to see it for a month. I've been reading it the changelog.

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
    const { status, trend, findings, monitored, operation, lastPull, bleep } = facts;
    // Nothing written by a repo or by another model goes in here.
    const summary = {
      status,
      trend,
      findings,
      monitored,
      outcome: operation?.outcome ?? null,
      madeItWorse: operation?.madeItWorse ?? false,
      putBackAsFound: operation?.provedReversal ?? false,
      backWithTheSameComplaint: operation?.readmittedAfterMs != null,
      lastPullRequest: lastPull && (lastPull.state === "open" ? "still waiting for a review" : lastPull.state),
      ownerIgnoredABleep: Boolean(bleep?.ignoredForDays),
    };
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
