// The private door. Only Matron is granted this service, and only a board can come through it.
import { type IncomingMessage, type Server, createServer } from "node:http";
import { BoardSnapshot } from "@matron/shared";

const MAX_BYTES = 256_000;

export function createIntake(save: (snapshot: BoardSnapshot) => void): Server {
  return createServer((request, response) => {
    const reply = (status: number, message: string) => response.writeHead(status, { "content-type": "text/plain" }).end(message);
    // The platform marks anything from the public internet. None of it belongs here.
    if (request.headers["x-sprite-public-internet"] !== undefined) return void reply(403, "Staff only");
    if (request.method !== "POST" || request.url !== "/board") return void reply(404, "Not found");
    readBody(request).then(
      (body) => {
        const board = BoardSnapshot.safeParse(body);
        if (!board.success) return reply(400, `That isn't a board: check ${board.error.issues.map(({ path }) => path.join(".") || "the whole thing").join(", ")}`);
        save(board.data);
        reply(204, "");
      },
      () => reply(400, "That can't be read"),
    );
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
