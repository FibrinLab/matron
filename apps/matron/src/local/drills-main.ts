// `npm run board` starts this beside the board, so that its drills work.
import { fileURLToPath } from "node:url";
import { openLocalDrills } from "./drills.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const url = await openLocalDrills({ patientsDir: `${root}patients`, dir: `${root}.ward/drills`, port: Number(process.env.DRILL_PORT ?? 8082) });
console.log(`drills listening on ${url}`);
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => process.exit(0));
