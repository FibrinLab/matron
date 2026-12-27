import { readSnapshot, snapshotTag } from "../../../lib/store.ts";

export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  const etag = snapshotTag();
  const headers = { etag, "cache-control": "no-cache" };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return Response.json(readSnapshot(), { headers });
}
