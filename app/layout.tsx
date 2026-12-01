import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ShiftPulse — Planificare ture medicale",
  description: "ShiftPulse: aplicație web pentru planificarea turelor medicale, cu date salvate privat în browser",
  applicationName: "ShiftPulse",
  appleWebApp: { title: "ShiftPulse", capable: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro">
      <body>{children}</body>
    </html>
  );
}
