import { NextResponse } from "next/server";
import { addStaffMember, deleteStaffMember, getStaff, renameStaffMember } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ staff: getStaff() });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { name?: string };
    if (!body.name || !body.name.trim()) {
      return NextResponse.json({ error: "Numele este obligatoriu" }, { status: 400 });
    }
    const member = addStaffMember(body.name);
    return NextResponse.json({ member, staff: getStaff() }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Eroare la adăugare" },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as { id?: string; name?: string };
    if (!body.id || typeof body.name !== "string") {
      return NextResponse.json({ error: "ID și nume obligatorii" }, { status: 400 });
    }
    renameStaffMember(body.id, body.name);
    return NextResponse.json({ ok: true, staff: getStaff() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Eroare la redenumire" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "ID lipsă" }, { status: 400 });
  }
  deleteStaffMember(id);
  return NextResponse.json({ ok: true, staff: getStaff() });
}
