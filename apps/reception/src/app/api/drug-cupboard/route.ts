import { DrugCupboard } from "../../../lib/drug-cupboard.ts";
import { readOwnJson } from "../../../lib/request-body.ts";

const cupboard = new DrugCupboard({
  gateway: process.env.GITHUB_GATEWAY_URL || null,
  hide: (process.env.HIDDEN_NAMES ?? "").split(",").map((name) => name.trim()),
});

export async function POST(request: Request): Promise<Response> {
  if ((await readOwnJson(request, 100)) === null) return Response.json({ error: "Staff only" }, { status: 400 });
  return Response.json(await cupboard.open());
}
