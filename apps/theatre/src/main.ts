import type { AddressInfo } from "node:net";
import { createTheatre } from "./server.ts";
import { killRunning } from "./test-runner.ts";

const root = process.env.THEATRE_ROOT;
if (!root) throw new Error("Set THEATRE_ROOT to the folder theatre should work in");

const server = createTheatre(root);
server.listen(Number(process.env.PORT ?? 8080), process.env.HOST ?? "127.0.0.1", () => {
  // The local host reads this line to learn the port.
  console.log(`theatre listening on ${(server.address() as AddressInfo).port}`);
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    killRunning();
    process.exit(0);
  });
}
