import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import "./ward.css";

// Phones don't have Comic Sans. This is the next worst thing.
const comic = localFont({ src: "./fonts/comic-neue-700.woff2", weight: "700", variable: "--font-comic", display: "swap" });

export const metadata: Metadata = {
  title: "St Sprite's General Hospital",
  description: "Matron is a ward sister for your side projects. She scores them, treats the sickest, and puts back anything she makes worse.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#14532d" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB" className={comic.variable}>
      <body>{children}</body>
    </html>
  );
}
