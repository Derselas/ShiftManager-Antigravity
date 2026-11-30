import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ShiftManager Web — Planificare ture medicale",
  description: "Aplicație web full-stack (Next.js + SQLite) pentru planificarea turelor medicale",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro">
      <body>{children}</body>
    </html>
  );
}
