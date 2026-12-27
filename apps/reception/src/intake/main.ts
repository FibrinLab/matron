import { saveSnapshot } from "../lib/store.ts";
import { createIntake } from "./server.ts";

const port = Number(process.env.INTAKE_PORT ?? 8081);
createIntake(saveSnapshot).listen(port, process.env.HOST ?? "127.0.0.1", () => console.log(`intake listening on ${port}`));
