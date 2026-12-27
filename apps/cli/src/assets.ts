import { fileURLToPath } from "node:url";

/** The built programs, the packed board and the demo patients. They sit beside the CLI once it's bundled, and in `dist` in the repo. */
export const assetsDir = fileURLToPath(new URL(import.meta.url.endsWith(".ts") ? "../../../dist/" : "./", import.meta.url));
