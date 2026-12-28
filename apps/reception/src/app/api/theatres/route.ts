import { TrioReport, TrioRequest } from "@matron/shared";
import { DrillDesk } from "../../../lib/drills.ts";
import { readOwnJson } from "../../../lib/request-body.ts";
import { trioReport } from "../../../lib/store.ts";
import { identifyVisitor } from "../visitor.ts";

export const dynamic = "force-dynamic";

const desk = new DrillDesk<TrioRequest, TrioReport>({
  matron: process.env.DRILL_URL || null, path: "/theatres", parse: (value): TrioReport => TrioReport.parse(value), saved: trioReport,
});
const headers = { "cache-control": "no-store" };

export async function GET(): Promise<Response> {
  return Response.json(await desk.look(), { headers });
}

export async function POST(request: Request): Promise<Response> {
  const wanted = TrioRequest.safeParse(await readOwnJson(request, 100));
  if (!wanted.success) return Response.json({ error: "Not that door" }, { status: 400, headers });
  return Response.json(await desk.start(await identifyVisitor(request), wanted.data), { headers });
}
