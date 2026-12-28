// Finishes the exported site: the files it shares with Reception, and the headers Cloudflare sends with it.
import { createHash } from "node:crypto";
import { cpSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const out = fileURLToPath(new URL("out/", import.meta.url));
const reception = fileURLToPath(new URL("../reception/", import.meta.url));
cpSync(`${reception}public`, out, { recursive: true });
cpSync(`${reception}src/app/icon.svg`, `${out}icon.svg`);

// Reception gives each request its own nonce. These pages are built once, so each inline script is allowed by its hash.
const hashes = new Set();
for (const page of readdirSync(out, { recursive: true }).filter((file) => file.endsWith(".html"))) {
  for (const [, attributes, script] of readFileSync(out + page, "utf8").matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (!/\ssrc=/.test(attributes)) hashes.add(`'sha256-${createHash("sha256").update(script).digest("base64")}'`);
  }
}
const policy = [
  "default-src 'none'",
  `script-src 'self' ${[...hashes].join(" ")}`,
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  // GitHub is for the walk-in clinic, which the visitor's own browser runs.
  "connect-src 'self' https://api.github.com",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
// Cloudflare ignores a line longer than this, and the page would then have no policy at all.
if (policy.length > 1900) throw new Error(`The security policy is too long for a _headers file: ${policy.length} characters`);
writeFileSync(
  `${out}_headers`,
  `/*
  content-security-policy: ${policy}
  x-content-type-options: nosniff
  referrer-policy: no-referrer
/_next/static/*
  cache-control: public, max-age=31536000, immutable
`,
);
console.log(`built apps/front/out, with ${hashes.size} inline scripts allowed`);
