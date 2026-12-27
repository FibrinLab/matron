// The one thing Reception may ask of Matron's Sprite: to start a drill from the fixed list, or to say how it's going.
import { type IncomingMessage, type Server, createServer } from "node:http";
import { DrillRequest } from "@matron/shared";
import type { DrillRoom } from "./drill.ts";

const MAX_BYTES = 200;

export function createDrillServer(room: DrillRoom): Server {
  return createServer((request, response) => {
    const reply = (status: number, body: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    // The platform marks anything from the public internet. None of it belongs here.
    if (request.headers["x-sprite-public-internet"] !== undefined) return void reply(403, { error: "Staff only" });
    if (request.url !== "/drills") return void reply(404, { error: "Not found" });
    if (request.method === "GET") return void reply(200, room.report());
    if (request.method !== "POST") return void reply(405, { error: "Not allowed" });
    readBody(request)
      .then((body) => {
        const wanted = DrillRequest.safeParse(body);
        if (!wanted.success) return reply(400, { error: "That isn't on the list" });
        const report = room.start(wanted.data.treatment);
        reply(report.refusal === null ? 202 : 409, report);
      })
      .catch(() => reply(400, { error: "That can't be read" }));
  });
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error("Too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
