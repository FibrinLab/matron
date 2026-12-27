// Theatre: runs code nobody trusts, and holds nothing worth stealing (spec section 7).
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { type IncomingMessage, type Server, createServer } from "node:http";
import { join } from "node:path";
import { AdmissionRequest, type Job, JobRequest, type SuiteRun, type TheatreHealth } from "@matron/shared";
import { z } from "zod";
import type { Sandbox } from "./sandbox.ts";
import { install, runTests } from "./test-runner.ts";
import { BadRequest, applyFiles, hashSource, writeSource } from "./workspace.ts";

const MAX_BODY_BYTES = 32_000_000;

type Reply = [status: number, body: unknown];

/** Everything theatre knows lives under `root`, so restoring that folder restores theatre. */
export function createTheatre(root: string, sandbox: Sandbox | null = null): Server {
  const processId = `${process.pid}-${randomUUID().slice(0, 8)}`;
  const workspace = join(root, "workspace");
  const admissionFile = join(root, "admission.json");
  const marker = join(root, "CONTAMINATED");
  mkdirSync(root, { recursive: true });

  let job: Job | null = null;

  const health = (): TheatreHealth => ({
    state: job?.status === "running" ? "busy" : "idle",
    processId,
    admission: existsSync(admissionFile) ? JSON.parse(readFileSync(admissionFile, "utf8")) : null,
    sourceHash: hashSource(workspace),
    contaminated: existsSync(marker),
  });

  const admit = (body: unknown): Reply => {
    const { files, ...admission } = AdmissionRequest.parse(body);
    if (existsSync(workspace)) return [409, { error: "Theatre isn't clean. Restore it first" }];
    writeSource(workspace, files);
    writeFileSync(admissionFile, JSON.stringify(admission));
    return [201, { sourceHash: hashSource(workspace) }];
  };

  const operate = async (request: JobRequest): Promise<SuiteRun[]> => {
    if (request.kind === "baseline") {
      await install(workspace);
      return [await runTests(workspace, request.testTimeoutMs, sandbox), await runTests(workspace, request.testTimeoutMs, sandbox)];
    }
    if (request.kind === "treat") {
      // Written first: from here on, only a restore makes this disk clean again.
      writeFileSync(marker, new Date().toISOString(), { flush: true });
      applyFiles(workspace, request.files);
    }
    return [await runTests(workspace, request.testTimeoutMs, sandbox)];
  };

  const startJob = (body: unknown): Reply => {
    const request = JobRequest.parse(body);
    if (job?.status === "running") return [409, { error: "Theatre is in use" }];
    if (!existsSync(admissionFile)) return [409, { error: "Nobody has been admitted" }];
    if (existsSync(marker)) return [409, { error: "Theatre is contaminated. Restore it first" }];
    const id = randomUUID();
    job = { id, status: "running" };
    operate(request).then(
      (runs) => (job = { id, status: "done", runs }),
      (error) => (job = { id, status: "failed", error: String(error?.message ?? error) }),
    );
    return [202, job];
  };

  const route = async (request: IncomingMessage): Promise<Reply> => {
    const path = new URL(request.url ?? "/", "http://theatre").pathname;
    const call = `${request.method} ${path}`;
    if (call === "GET /health") return [200, health()];
    if (call === "POST /admissions") return admit(await readJson(request));
    if (call === "POST /jobs") return startJob(await readJson(request));
    if (request.method === "GET" && path.startsWith("/jobs/")) {
      return job && path === `/jobs/${job.id}` ? [200, job] : [404, { error: "No such job" }];
    }
    return [404, { error: "Not found" }];
  };

  return createServer((request, response) => {
    route(request)
      .catch((error): Reply => {
        if (error instanceof z.ZodError) return [400, { error: z.prettifyError(error) }];
        if (error instanceof BadRequest) return [400, { error: error.message }];
        console.error(error);
        return [500, { error: "Internal error" }];
      })
      .then(([status, body]) => {
        response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      });
  });
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new BadRequest("The request is too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new BadRequest("The request isn't valid JSON");
  }
}
