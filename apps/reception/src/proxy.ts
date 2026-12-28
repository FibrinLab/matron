import { type NextRequest, NextResponse } from "next/server";
import { PASS_HEADER, admit } from "./lib/front-door.ts";

/** Nothing on the page may load from anywhere else, and only our own scripts run. */
export function proxy(request: NextRequest): NextResponse {
  const path = request.nextUrl.pathname;
  const { FRONT_DOOR_HASH: passHash, FRONT_URL: front } = process.env;
  const where = admit({ passHash, pass: request.headers.get(PASS_HEADER), path });
  if (where === "front" && front) return NextResponse.redirect(new URL(path, front));
  if (where !== "in") return new NextResponse("Staff only", { status: 403 });
  // The rest is for pages.
  if (path !== "/" && path !== "/docs") return NextResponse.next();

  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === "development";
  const policy = [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' data:",
    "font-src 'self'",
    // GitHub is for the walk-in clinic, which the visitor's own browser runs.
    "connect-src 'self' https://api.github.com",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("content-security-policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("content-security-policy", policy);
  return response;
}

export const config = { matcher: "/:path*" };
