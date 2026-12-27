import { cookies } from "next/headers";
import { z } from "zod";
import { newVisitorId } from "../../lib/visiting-hours.ts";

const COOKIE = "visitor";
const { VISITOR_ADDRESS_HEADER: addressHeader } = process.env;

/**
 * Who is asking, for the limits. Only a header the platform sets can be
 * trusted. Without one, a cookie will do, and the daily caps still hold.
 */
export async function identifyVisitor(request: Request): Promise<string> {
  const address = addressHeader ? request.headers.get(addressHeader) : null;
  const jar = await cookies();
  const known = z.uuid().safeParse(jar.get(COOKIE)?.value);
  const cookie = known.success ? known.data : newVisitorId();
  if (!known.success) {
    const secure = request.headers.get("x-forwarded-proto") === "https";
    jar.set(COOKIE, cookie, { httpOnly: true, sameSite: "strict", secure, path: "/api" });
  }
  return address ?? cookie;
}
