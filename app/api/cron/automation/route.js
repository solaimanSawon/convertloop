import { NextResponse } from "next/server";
import { runAutomationForAll } from "@/lib/automation";

export const dynamic = "force-dynamic";

// Daily automation run (Vercel Cron, 03:00 UTC = 09:00 Asia/Dhaka).
// Protected by Authorization: Bearer $CRON_SECRET — Vercel sends this
// automatically when CRON_SECRET is set in the project environment.
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET is not configured" },
      { status: 503 },
    );
  }
  const auth = request.headers.get("authorization") || "";
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const result = await runAutomationForAll();
  return NextResponse.json({ ok: true, ...result });
}
