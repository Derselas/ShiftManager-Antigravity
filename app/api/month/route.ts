import { NextResponse } from "next/server";
import { getMonthBundle, replaceMonthSchedule } from "@/lib/db";
import type { Schedule } from "@/lib/types";

export const dynamic = "force-dynamic";

function parseYearMonth(url: URL): { year: number; month: number } | null {
  const year = Number(url.searchParams.get("year"));
  const month = Number(url.searchParams.get("month"));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 0 || month > 11) {
    return null;
  }
  return { year, month };
}

export async function GET(request: Request) {
  const parsed = parseYearMonth(new URL(request.url));
  if (!parsed) {
    return NextResponse.json({ error: "Parametrii year/month sunt invalizi" }, { status: 400 });
  }
  const bundle = getMonthBundle(parsed.year, parsed.month);
  return NextResponse.json(bundle);
}

export async function PUT(request: Request) {
  try {
    const body = (await request.json()) as { year?: number; month?: number; schedule?: Schedule };
    if (
      !Number.isInteger(body.year) ||
      !Number.isInteger(body.month) ||
      body.month! < 0 ||
      body.month! > 11 ||
      !body.schedule ||
      typeof body.schedule !== "object"
    ) {
      return NextResponse.json({ error: "Date invalide pentru salvarea lunii" }, { status: 400 });
    }
    replaceMonthSchedule(body.year!, body.month!, body.schedule);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Eroare la salvare" },
      { status: 500 },
    );
  }
}
