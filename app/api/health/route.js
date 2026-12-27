import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await query("SELECT 1 AS ok");
    return NextResponse.json({ ok: true, service: "convertloop", database: "connected" });
  } catch (err) {
    return NextResponse.json(
      { ok: false, service: "convertloop", database: "error", error: err.message },
      { status: 503 },
    );
  }
}
