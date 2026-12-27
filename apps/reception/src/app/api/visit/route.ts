import { z } from "zod";
import { claudeMatron, gatewayClient } from "../../../lib/claude-matron.ts";
import { readOwnJson } from "../../../lib/request-body.ts";
import { readSnapshot, visitCount } from "../../../lib/store.ts";
import { LIMITS, VisitingHours } from "../../../lib/visiting-hours.ts";
import { identifyVisitor } from "../visitor.ts";

const Message = z.strictObject({ message: z.string().trim().min(1).max(LIMITS.messageLength), fresh: z.boolean() });

const { CLAUDE_GATEWAY_URL: gateway, VISITING_MODEL: model = "claude-haiku-5-5" } = process.env;
const visitingHours = new VisitingHours({
  answer: gateway ? claudeMatron(gatewayClient(gateway), model, readSnapshot) : null,
  daily: visitCount,
  readBoard: readSnapshot,
});

export async function POST(request: Request): Promise<Response> {
  const body = Message.safeParse(await readOwnJson(request, 4096));
  if (!body.success) return Response.json({ error: `Between 1 and ${LIMITS.messageLength} characters, please.` }, { status: 400 });

  return Response.json(await visitingHours.say(await identifyVisitor(request), body.data.message, body.data.fresh));
}
