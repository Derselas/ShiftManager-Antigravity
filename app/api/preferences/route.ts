import { NextResponse } from "next/server";
import { saveStaffPreference } from "@/lib/db";
import type { Preference } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    const body = (await request.json()) as {
      year?: number;
      month?: number;
      staffId?: string;
      pref?: Preference;
    };
    if (
      !Number.isInteger(body.year) ||
      !Number.isInteger(body.month) ||
      !body.staffId ||
      !body.pref
    ) {
      return NextResponse.json({ error: "Date preferințe invalide" }, { status: 400 });
    }
    saveStaffPreference(body.year!, body.month!, body.staffId, body.pref);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Eroare la salvare preferințe" },
      { status: 500 },
    );
  }
}
