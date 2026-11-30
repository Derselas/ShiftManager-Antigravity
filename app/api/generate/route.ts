import { NextResponse } from "next/server";
import { addMonthVersion, getMonthBundle, replaceMonthSchedule } from "@/lib/db";
import { generateSchedule } from "@/lib/generator";
import type { Schedule } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { year?: number; month?: number };
    if (
      !Number.isInteger(body.year) ||
      !Number.isInteger(body.month) ||
      body.month! < 0 ||
      body.month! > 11
    ) {
      return NextResponse.json({ error: "Parametrii year/month sunt invalizi" }, { status: 400 });
    }

    const year = body.year!;
    const month = body.month!;
    const current = getMonthBundle(year, month);
    const leaves = Object.fromEntries(
      Object.entries(current.schedule).filter(([, v]) => v === "C"),
    ) as Schedule;

    const t0 = performance.now();
    const nextSchedule = generateSchedule(
      year,
      month,
      leaves,
      current.staff,
      current.prefs,
      current.rules,
      current.previous,
      current.following,
    );
    const elapsedMs = Math.max(1, Math.round(performance.now() - t0));

    replaceMonthSchedule(year, month, nextSchedule);
    const label = `Generat ${new Date().toLocaleTimeString("ro-RO", {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
    addMonthVersion(year, month, label, nextSchedule);

    const bundle = getMonthBundle(year, month);
    return NextResponse.json({ bundle, elapsedMs });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Eroare la generare" },
      { status: 500 },
    );
  }
}
