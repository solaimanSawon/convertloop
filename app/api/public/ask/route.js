import { NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { publicRateLimited } from "@/lib/auth";
import { answerQuestion } from "@/lib/integrations";

// Public FAQ/AI question answering for one brand's chat widget.
const schema = z.object({
  slug: z.string().trim().min(1).max(80),
  question: z.string().trim().min(2).max(1000),
});

export async function POST(request) {
  if (publicRateLimited(request, "ask", 30)) {
    return NextResponse.json({ error: "Too many requests. Please wait a minute." }, { status: 429 });
  }
  let payload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }
  const [brand] = await query(
    "SELECT id, name, slug FROM brands WHERE slug = $1",
    [parsed.data.slug],
  );
  if (!brand) return NextResponse.json({ error: "Brand not found" }, { status: 404 });

  const { answer, source } = await answerQuestion(brand, parsed.data.question);
  return NextResponse.json({ ok: true, answer, source });
}
