import type { ReactNode } from "react";
import "./style.css";

export const metadata = { title: "Start a migration: Migrata Systems API (Next.js)" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
