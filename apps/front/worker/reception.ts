// The only way from Cloudflare to the Sprites. Reception answers nobody without the pass.
import { BoardSnapshot, DrillReport, TrioReport } from "@matron/shared";
import { z } from "zod";

export interface ReceptionAddress {
  RECEPTION_URL: string;
  FRONT_DOOR_PASS: string;
}

export const Board = BoardSnapshot.nullable();
const state = z.enum(["open", "closed", "unreachable", "enough"]);
export const DrillAnswer = z.object({ state, report: DrillReport.nullable() });
export const TrioAnswer = z.object({ state, report: TrioReport.nullable() });
export type TrioAnswer = z.infer<typeof TrioAnswer>;
export type DrillAnswer = z.infer<typeof DrillAnswer>;

/** Throws unless Reception answered in JSON. A sleeping or locked Sprite answers with a web page, which is no use to anybody. */
export async function askReception(
  { RECEPTION_URL, FRONT_DOOR_PASS }: ReceptionAddress,
  path: string,
  post?: { visitor: string; body: string },
  fetcher: typeof fetch = fetch,
): Promise<{ status: number; value: unknown }> {
  const response = await fetcher(new URL(path, RECEPTION_URL).href, {
    method: post ? "POST" : "GET",
    headers: { "x-front-door": FRONT_DOOR_PASS, ...(post ? { "content-type": "application/json", "x-visitor": post.visitor } : {}) },
    body: post?.body ?? null,
    redirect: "manual",
    // Claude is given 20 seconds, twice, and a Sprite may have to wake up first.
    signal: AbortSignal.timeout(post ? 50_000 : 20_000),
  });
  if (!response.headers.get("content-type")?.startsWith("application/json")) {
    await response.body?.cancel();
    throw new Error(`Reception answered ${response.status} without any JSON`);
  }
  return { status: response.status, value: await response.json() };
}

/**
 * Who is asking, for Reception's limits. One home or phone holds a whole /64 of
 * IPv6 addresses, so only that half counts.
 */
export function visitorFrom(address: string | null): string {
  if (!address?.includes(":")) return address ?? "unknown";
  const [start = "", end] = address.toLowerCase().split("::");
  const groups = start.split(":").filter(Boolean);
  if (end !== undefined) {
    const last = end.split(":").filter(Boolean);
    while (groups.length + last.length < 8) groups.push("0");
    groups.push(...last);
  }
  return `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
