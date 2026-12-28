// All that Reception may ask of Matron's Sprite: to start a drill or open three theatres, or to say how either is going.
import { type IncomingMessage, type Server, createServer } from "node:http";
import { DRILL_REQUEST_LIMIT, DrillRequest, TrioRequest } from "@matron/shared";
import type { z } from "zod";
import type { DrillRoom } from "./drill.ts";
import type { TrioTheatre } from "./trio-theatre.ts";

export function createDrillServer(room: DrillRoom, trio: TrioTheatre | null = null): Server {
  return createServer((request, response) => {
    const reply = (status: number, body: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    // The platform marks anything from the public internet. None of it belongs here.
    if (request.headers["x-sprite-public-internet"] !== undefined) return void reply(403, { error: "Staff only" });
    const wants = request.url === "/drills" ? room : request.url === "/theatres" ? trio : null;
    if (!wants) return void reply(404, { error: "Not found" });
    if (request.method === "GET") return void reply(200, wants.report());
    if (request.method !== "POST") return void reply(405, { error: "Not allowed" });
    readBody(request)
      .then((body) => {
        const report = wants === trio ? begin(TrioRequest, body, (wanted) => trio!.start(wanted)) : begin(DrillRequest, body, (wanted) => room.start(wanted));
        if (!report) return reply(400, { error: "That isn't on the list" });
        reply(report.refusal === null ? 202 : 409, report);
      })
      .catch(() => reply(400, { error: "That can't be read" }));
  });
}

function begin<Request, Report>(schema: z.ZodType<Request>, body: unknown, start: (wanted: Request) => Report): Report | null {
  const wanted = schema.safeParse(body);
  return wanted.success ? start(wanted.data) : null;
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > DRILL_REQUEST_LIMIT) throw new Error("Too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
