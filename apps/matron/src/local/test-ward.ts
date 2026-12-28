// A complete ward for tests: a fake GitHub, scripted plans and a real local theatre.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LocalTheatreHost, TheatreClient } from "@matron/theatre";
import { BoardFeed } from "../board-feed.ts";
import { GitHub } from "../github.ts";
import { Memory } from "../memory.ts";
import { DEFAULT_LIMITS, type Ward, type WardPatient } from "../ward.ts";
import { readFolder } from "../read-folder.ts";
import { FakeGitHub, behindGateway } from "./fake-github.ts";
import { ScriptedPlanner } from "./scripted-planner.ts";
import { DEMO_SCRIPT, seedDemo } from "./demo.ts";

export const GATEWAY = "https://gateway.test";
export const patientsDir = fileURLToPath(new URL("../../../../patients", import.meta.url));

export async function openTestWard(start = Date.parse("2026-12-29T03:00:00Z")) {
  const dir = mkdtempSync(join(tmpdir(), "matron-ward-"));
  const clock = { offset: start - Date.now() };
  const now = () => Date.now() + clock.offset;
  const fake = new FakeGitHub(now);
  const repos = seedDemo(fake, "ward", patientsDir);
  const host = new LocalTheatreHost("theatre-1", join(dir, "theatre-1"));
  await host.open();
  const memory = new Memory(join(dir, "ward.sqlite"));
  const planner = new ScriptedPlanner(DEMO_SCRIPT("ward"));
  const log: string[] = [];
  const gateway = behindGateway(repos, fake.fetch);
  const board = new BoardFeed();
  const ward: Ward = {
    memory,
    github: new GitHub({ baseUrl: GATEWAY, fetch: gateway, retryMs: 1 }),
    planner,
    theatre: new TheatreClient(host, 20),
    copier: null,
    limits: { ...DEFAULT_LIMITS, testMs: 20_000, restoreMs: 10_000 },
    board,
    now,
    log: (line) => log.push(line),
  };
  const patients: WardPatient[] = repos.map((repo, index) => ({
    ...memory.savePatient({ repo, bed: index + 1, status: "active", public: true }),
    defaultBranch: "main",
    ciWorkflow: ".github/workflows/ci.yml",
  }));
  return {
    ward, fake, host, planner, patients, log, clock, gateway, readFolder,
    async close() {
      await host.kill();
      memory.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
