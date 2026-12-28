import type { Metadata } from "next";
import { metadata as reception } from "../../../reception/src/app/layout.tsx";

export { default, viewport } from "../../../reception/src/app/layout.tsx";
export const metadata: Metadata = { ...reception, icons: "/icon.svg" };
