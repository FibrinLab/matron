// Makes a new pass for the front door. Cloudflare gets the pass, this folder gets its hash, and nobody gets to see it.
//
//   npm run front:pass -- https://matron.<your-subdomain>.workers.dev
//
// Then deploy again, so that Reception knows the new hash.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { readWard, saveDeployment } from "../apps/cli/src/ward-folder.ts";
import { hashPass } from "../apps/reception/src/lib/front-door.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const { deployment } = readWard(root);
const url = process.argv[2] ?? deployment.front?.url;
if (!url) throw new Error("Which address is the page at? npm run front:pass -- https://...");

const pass = randomBytes(32).toString("base64url");
// Checked before Cloudflare is told, so a wrong address changes nothing.
const next = { ...deployment, front: { url: new URL(url).origin, passHash: hashPass(pass) } };
const { status } = spawnSync("npx", ["wrangler", "secret", "put", "FRONT_DOOR_PASS"], { cwd: `${root}apps/front`, input: pass, stdio: ["pipe", "inherit", "inherit"] });
if (status !== 0) throw new Error("Cloudflare didn't take the pass, so nothing was saved here");
saveDeployment(root, next);
console.log("Saved. Now run: npm run deploy -- --public --reception");
