// St Sprite's front door, on Cloudflare. Matron, theatre and Reception stay on Fly.io Sprites.
import { DurableObject } from "cloudflare:workers";
import { type Counter, Desk, type Limit, answer } from "./api.ts";
import type { DrillAnswer, ReceptionAddress, TrioAnswer } from "./reception.ts";

interface Env extends ReceptionAddress {
  DESK: DurableObjectNamespace<FrontDesk>;
  ASKING: Limit;
  LOOKING: Limit;
}

export class FrontDesk extends DurableObject<Env> {
  readonly #desk = new Desk(this.ctx.storage.kv, this.env);

  board() {
    return this.#desk.board();
  }
  drill() {
    return this.#desk.drill();
  }
  drillStarted(answer: DrillAnswer) {
    this.#desk.drillStarted(answer);
  }
  trio() {
    return this.#desk.trio();
  }
  trioStarted(answer: TrioAnswer) {
    this.#desk.trioStarted(answer);
  }
  countVisitor() {
    return this.#desk.countVisitor();
  }
}

export default {
  fetch(request, env) {
    const desk = env.DESK.get(env.DESK.idFromName("front")) as unknown as Counter;
    return answer(request, { ...env, desk, asking: env.ASKING, looking: env.LOOKING });
  },
} satisfies ExportedHandler<Env>;
