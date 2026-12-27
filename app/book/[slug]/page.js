import Link from "next/link";
import { notFound } from "next/navigation";
import { query } from "@/lib/db";
import {
  dhakaToday,
  dhakaNowMinutes,
  generateSlots,
  formatDate,
  formatTime,
} from "@/lib/domain";

export const dynamic = "force-dynamic";

// Public booking page: brand branding + real available slots for the next
// 7 days from working hours, minus already-booked appointments.
export default async function BookPage({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const [brand] = await query(
    `SELECT id, name, slug, accent, welcome_message, open_hour, close_hour,
            slot_minutes, work_days
     FROM brands WHERE slug = $1`,
    [slug],
  );
  if (!brand) notFound();

  const [services, bookedRows] = await Promise.all([
    query(
      "SELECT id, name, price_hint FROM services WHERE brand_id=$1 AND active=TRUE ORDER BY sort_order",
      [brand.id],
    ),
    query(
      `SELECT appt_date::text AS d, appt_time AS t FROM appointments
       WHERE brand_id=$1 AND status IN ('booked','confirmed') AND appt_date >= $2::date`,
      [brand.id, dhakaToday()],
    ),
  ]);

  const slots = generateSlots({
    today: dhakaToday(),
    days: 7,
    openHour: brand.open_hour,
    closeHour: brand.close_hour,
    slotMinutes: brand.slot_minutes,
    workDays: brand.work_days.split(",").map(Number),
    booked: new Set(bookedRows.map((r) => `${r.d} ${r.t}`)),
    nowMinutes: dhakaNowMinutes(),
  });

  return (
    <main className="public-wrap" style={{ maxWidth: 720 }}>
      <div className="chat-head">
        <div className="chat-avatar" style={{ background: brand.accent }}>
          {brand.name.slice(0, 1).toUpperCase()}
        </div>
        <div>
          <strong>Book with {brand.name}</strong>
          <div className="muted small">
            Open {formatTime(`${String(brand.open_hour).padStart(2, "0")}:00`)} –{" "}
            {formatTime(`${String(brand.close_hour).padStart(2, "0")}:00`)} ·{" "}
            {brand.slot_minutes}-minute slots
          </div>
        </div>
        <Link href={`/chat/${brand.slug}`} className="btn secondary small-btn" style={{ marginLeft: "auto" }}>
          Chat instead
        </Link>
      </div>

      {sp?.notice ? <div className="notice">{sp.notice}</div> : null}
      {sp?.error ? <div className="error-box">{sp.error}</div> : null}

      <div className="card">
        {slots.length ? (
          <form method="post" action="/api/public/book">
            <input type="hidden" name="slug" value={brand.slug} />
            <h3>Pick a date &amp; time</h3>
            {slots.map((day) => (
              <div className="slot-day" key={day.date}>
                <h4>{formatDate(day.date)}</h4>
                <div className="slot-grid">
                  {day.times.map((t) => (
                    <label key={t}>
                      <input type="radio" name="slot" value={`${day.date} ${t}`} required />
                      {formatTime(t)}
                    </label>
                  ))}
                </div>
              </div>
            ))}

            <h3 style={{ marginTop: "1.5rem" }}>Your details</h3>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="name">Name *</label>
                <input id="name" name="name" required />
              </div>
              <div className="field">
                <label htmlFor="service">Service</label>
                <select id="service" name="service">
                  {services.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                      {s.price_hint ? ` · ${s.price_hint}` : ""}
                    </option>
                  ))}
                  <option value="Something else">Something else</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="phone">Phone / WhatsApp</label>
                <input id="phone" name="phone" placeholder="+8801XXXXXXXXX" />
              </div>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input id="email" name="email" type="email" />
              </div>
            </div>
            <div className="field">
              <label htmlFor="notes">Notes (optional)</label>
              <textarea id="notes" name="notes" style={{ minHeight: 60 }} />
            </div>
            <button
              className="btn"
              type="submit"
              style={{ width: "100%", background: brand.accent, borderColor: brand.accent }}
            >
              Confirm booking
            </button>
          </form>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            No slots are available in the next 7 days. Please{" "}
            <Link href={`/chat/${brand.slug}`}>chat with us</Link> and we will fit you in.
          </p>
        )}
      </div>
      <p className="muted small" style={{ textAlign: "center", marginTop: "1rem" }}>
        Powered by <Link href="/">ConvertLoop</Link>
      </p>
    </main>
  );
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const [brand] = await query("SELECT name FROM brands WHERE slug = $1", [slug]);
  return { title: brand ? `Book with ${brand.name}` : "Book — ConvertLoop" };
}
