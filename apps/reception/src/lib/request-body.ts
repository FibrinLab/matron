/** Reads a small JSON body from our own page. Null means it was too big, not JSON, or from somewhere else. */
export async function readOwnJson(request: Request, maxBytes: number): Promise<unknown> {
  // JSON can't be posted across sites without a preflight, which nothing here answers.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return null;
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}
