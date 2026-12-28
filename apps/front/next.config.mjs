import { fileURLToPath } from "node:url";

/** @type {import("next").NextConfig} */
export default {
  // Plain files. Cloudflare serves them, and the Worker only answers /api.
  output: "export",
  images: { unoptimized: true },
  turbopack: { root: fileURLToPath(new URL("../..", import.meta.url)) },
  transpilePackages: ["@matron/shared"],
  // `npm run typecheck` covers this app, with the same compiler as the rest.
  typescript: { ignoreBuildErrors: true },
};
