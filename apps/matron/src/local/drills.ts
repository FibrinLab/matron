// Drills on a laptop, with a theatre of their own so that a round can run at the same time.
import { mkdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { LocalTheatreHost, TheatreClient } from "@matron/theatre";
import { createDrillServer } from "../drill-server.ts";
import { DrillRoom } from "../drill.ts";
import { Memory } from "../memory.ts";
import { readFolder } from "../read-folder.ts";
import { DEFAULT_LIMITS } from "../ward.ts";

/** Returns the address Reception should be given. Port 0 picks a free one. */
export async function openLocalDrills({ patientsDir, dir, port, theatreEntry }: { patientsDir: string; dir: string; port: number; theatreEntry?: string }): Promise<string> {
  mkdirSync(dir, { recursive: true });
  const host = new LocalTheatreHost("theatre-1", join(dir, "theatre-1"), {}, theatreEntry);
  await host.open();
  const room = new DrillRoom({
    memory: new Memory(join(dir, "drills.sqlite")),
    theatre: new TheatreClient(host, 200),
    place: "laptop",
    source: (patient) => readFolder(join(patientsDir, patient)),
    limits: DEFAULT_LIMITS,
    perDay: Infinity,
  });
  const server = createDrillServer(room);
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
