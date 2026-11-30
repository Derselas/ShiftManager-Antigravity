import { NextResponse } from "next/server";
import { getRules, saveRules } from "@/lib/db";
import type { Rules } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ rules: getRules() });
}

export async function PUT(request: Request) {
  try {
    const body = (await request.json()) as { rules?: Rules };
    if (!body.rules || typeof body.rules !== "object") {
      return NextResponse.json({ error: "Reguli invalide" }, { status: 400 });
    }
    const rules = saveRules(body.rules);
    return NextResponse.json({ rules });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Eroare la salvare reguli" },
      { status: 500 },
    );
  }
}
