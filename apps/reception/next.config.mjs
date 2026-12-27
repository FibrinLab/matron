import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** @type {import("next").NextConfig} */
export default {
  // A self-contained server, so a Sprite never needs to install anything.
  output: "standalone",
  outputFileTracingRoot: root,
  // The board has no pictures to resize, so scripts/pack.mjs leaves the resizer out.
  images: { unoptimized: true },
  turbopack: { root },
  transpilePackages: ["@matron/shared"],
  poweredByHeader: false,
  // `npm run typecheck` covers this app, with the same compiler as the rest.
  typescript: { ignoreBuildErrors: true },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "x-content-type-options", value: "nosniff" },
          { key: "referrer-policy", value: "no-referrer" },
        ],
      },
    ];
  },
};
