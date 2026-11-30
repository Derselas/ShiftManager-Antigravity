import { NextResponse } from "next/server";
import { exportDatabaseBackup, importDatabaseBackup } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const now = new Date();
  const year = Number(url.searchParams.get("year") ?? now.getFullYear());
  const month = Number(url.searchParams.get("month") ?? now.getMonth());
  const backup = exportDatabaseBackup(year, month);
  return NextResponse.json(backup);
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const result = importDatabaseBackup(body);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Fișier backup invalid" },
      { status: 400 },
    );
  }
}
