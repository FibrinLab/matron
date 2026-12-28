import { DRILL_REQUEST_LIMIT, DrillReport, DrillRequest } from "@matron/shared";
import { DrillDesk } from "../../../lib/drills.ts";
import { readOwnJson } from "../../../lib/request-body.ts";
import { drillReport } from "../../../lib/store.ts";
import { identifyVisitor } from "../visitor.ts";

export const dynamic = "force-dynamic";

const desk = new DrillDesk<DrillRequest, DrillReport>({ matron: process.env.DRILL_URL || null, path: "/drills", parse: (value): DrillReport => DrillReport.parse(value), saved: drillReport });
const headers = { "cache-control": "no-store" };

export async function GET(): Promise<Response> {
  return Response.json(await desk.look(), { headers });
}

export async function POST(request: Request): Promise<Response> {
  const wanted = DrillRequest.safeParse(await readOwnJson(request, DRILL_REQUEST_LIMIT));
  if (!wanted.success) return Response.json({ error: "That isn't a treatment" }, { status: 400, headers });
  return Response.json(await desk.start(await identifyVisitor(request), wanted.data), { headers });
}
