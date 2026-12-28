// When the public page is on Cloudflare, Reception only answers Cloudflare. She holds a hash, so there's no pass here to steal.
import { createHash, timingSafeEqual } from "node:crypto";

export const PASS_HEADER = "x-front-door";
export const hashPass = (pass: string): string => createHash("sha256").update(pass).digest("hex");

/** Where a request goes: in, round to the front door, or away. No hash means that this copy of the ward is its own front door. */
export function admit(options: { passHash: string | undefined; pass: string | null; path: string }): "in" | "front" | "away" {
  const { passHash, pass, path } = options;
  if (!passHash) return "in";
  const held = Buffer.from(hashPass(pass ?? ""));
  const wanted = Buffer.from(passHash);
  if (pass && held.length === wanted.length && timingSafeEqual(held, wanted)) return "in";
  return path === "/" || path === "/docs" ? "front" : "away";
}
