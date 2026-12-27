import Link from "next/link";
import { requireUser, getCurrentBrand } from "@/lib/auth";
import { query } from "@/lib/db";
import { PLANS } from "@/lib/domain";
import { chatLink, bookingLink } from "@/lib/automation";
import { createBrandAction, deleteBrandAction, switchBrandAction } from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Brands — ConvertLoop" };

export default async function BrandsPage({ searchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const { brand: current, brands } = await getCurrentBrand(user);
  const limit = PLANS[user.plan]?.brandLimit ?? 1;

  const counts = await query(
    `SELECT b.id, COUNT(DISTINCT l.id)::int AS leads,
            COUNT(DISTINCT a.id) FILTER (WHERE a.status IN ('booked','confirmed'))::int AS appointments
     FROM brands b
     LEFT JOIN leads l ON l.brand_id = b.id
     LEFT JOIN appointments a ON a.brand_id = b.id
     WHERE b.user_id=$1 GROUP BY b.id`,
    [user.id],
  );
  const countMap = Object.fromEntries(counts.map((c) => [c.id, c]));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Brands</h1>
          <p className="muted" style={{ margin: 0 }}>
            {brands.length} of {limit === Infinity ? "unlimited" : limit} brands on your{" "}
            {PLANS[user.plan]?.label} plan. Each brand is white-label: its own
            widget, booking page, pipeline and follow-ups.
          </p>
        </div>
      </div>
      {params?.notice ? <div className="notice">{params.notice}</div> : null}
      {params?.error ? <div className="error-box">{params.error}</div> : null}

      <div className="cards" style={{ marginBottom: "1.5rem" }}>
        {brands.map((b) => (
          <div className="card" key={b.id}>
            <h3>
              <span
                style={{
                  display: "inline-block", width: 12, height: 12, borderRadius: "50%",
                  background: b.accent, marginRight: 8,
                }}
              />
              {b.name}
              {current && b.id === current.id ? (
                <span className="badge qualified" style={{ marginLeft: 8 }}>current</span>
              ) : null}
            </h3>
            <p>
              {countMap[b.id]?.leads || 0} leads · {countMap[b.id]?.appointments || 0} active appointments
            </p>
            <p className="small" style={{ marginTop: "0.5rem" }}>
              Chat: <Link href={`/chat/${b.slug}`}>{chatLink(b.slug)}</Link>
              <br />
              Booking: <Link href={`/book/${b.slug}`}>{bookingLink(b.slug)}</Link>
            </p>
            <div className="actions-row">
              <form action={switchBrandAction}>
                <input type="hidden" name="brand_id" value={b.id} />
                <button className="btn secondary small-btn" type="submit">
                  Open this brand
                </button>
              </form>
              <form action={deleteBrandAction}>
                <input type="hidden" name="brand_id" value={b.id} />
                <button className="btn danger small-btn" type="submit">
                  Delete brand
                </button>
              </form>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <h3>Add a brand</h3>
        {brands.length >= limit ? (
          <p className="muted" style={{ margin: 0 }}>
            You have reached the {PLANS[user.plan]?.label} plan limit of {limit} brand(s).{" "}
            <Link href="/settings">Request an upgrade in Settings</Link> to add more.
          </p>
        ) : (
          <form action={createBrandAction}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="name">Brand / business name</label>
                <input id="name" name="name" required placeholder="e.g. City Coaching Centre" />
              </div>
              <div className="field">
                <label htmlFor="slug">URL slug (optional)</label>
                <input id="slug" name="slug" placeholder="city-coaching" />
              </div>
            </div>
            <button className="btn" type="submit">Create brand</button>
            <p className="muted small" style={{ marginTop: "0.6rem" }}>
              Default services, FAQs and the follow-up sequence are set up
              automatically — edit them any time.
            </p>
          </form>
        )}
      </div>
    </>
  );
}
