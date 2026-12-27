import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "St Sprite's General Hospital" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
