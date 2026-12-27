import { cookies } from "next/headers";
import { z } from "zod";
import { claudeMatron, gatewayClient } from "../../../lib/claude-matron.ts";
import { readOwnJson } from "../../../lib/request-body.ts";
import { readSnapshot, visitCount } from "../../../lib/store.ts";
import { LIMITS, VisitingHours, newVisitorId } from "../../../lib/visiting-hours.ts";

const COOKIE = "visitor";
const Message = z.strictObject({ message: z.string().trim().min(1).max(LIMITS.messageLength), fresh: z.boolean() });

const { CLAUDE_GATEWAY_URL: gateway, VISITING_MODEL: model = "claude-haiku-5-5", VISITOR_ADDRESS_HEADER: addressHeader } = process.env;
const visitingHours = new VisitingHours({
  answer: gateway ? claudeMatron(gatewayClient(gateway), model, readSnapshot) : null,
  daily: visitCount,
  readBoard: readSnapshot,
});

export async function POST(request: Request): Promise<Response> {
  const body = Message.safeParse(await readOwnJson(request, 4096));
  if (!body.success) return Response.json({ error: `Between 1 and ${LIMITS.messageLength} characters, please.` }, { status: 400 });

  // Only a header the platform sets can be trusted. Without one, a cookie will do, and the daily cap still holds.
  const address = addressHeader ? request.headers.get(addressHeader) : null;
  const jar = await cookies();
  const known = z.uuid().safeParse(jar.get(COOKIE)?.value);
  const cookie = known.success ? known.data : newVisitorId();
  if (!known.success) {
    const secure = request.headers.get("x-forwarded-proto") === "https";
    jar.set(COOKIE, cookie, { httpOnly: true, sameSite: "strict", secure, path: "/api/visit" });
  }
  return Response.json(await visitingHours.say(address ?? cookie, body.data.message, body.data.fresh));
}
