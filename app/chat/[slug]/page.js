import Link from "next/link";
import { notFound } from "next/navigation";
import { query } from "@/lib/db";
import ChatWidget from "./ChatWidget";

export const dynamic = "force-dynamic";

// Public chat page for one brand. Exposes only that brand's public info:
// name, accent, welcome message and active services.
export default async function ChatPage({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const [brand] = await query(
    "SELECT id, name, slug, accent, welcome_message FROM brands WHERE slug = $1",
    [slug],
  );
  if (!brand) notFound();
  const services = await query(
    "SELECT id, name, description, price_hint FROM services WHERE brand_id=$1 AND active=TRUE ORDER BY sort_order",
    [brand.id],
  );
  const embed = sp?.embed === "1";

  return (
    <main className="chat-wrap">
      <div className="chat-head">
        <div className="chat-avatar" style={{ background: brand.accent }}>
          {brand.name.slice(0, 1).toUpperCase()}
        </div>
        <div>
          <strong>{brand.name}</strong>
          <div className="muted small">Typically replies within a few hours</div>
        </div>
        {!embed ? (
          <Link href={`/book/${brand.slug}`} className="btn secondary small-btn" style={{ marginLeft: "auto" }}>
            Book appointment
          </Link>
        ) : null}
      </div>

      <ChatWidget brand={brand} services={services} />

      <p className="muted small" style={{ textAlign: "center", marginTop: "1.25rem" }}>
        Powered by <Link href="/">ConvertLoop</Link>
      </p>
    </main>
  );
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const [brand] = await query("SELECT name FROM brands WHERE slug = $1", [slug]);
  return { title: brand ? `Chat with ${brand.name}` : "Chat — ConvertLoop" };
}
