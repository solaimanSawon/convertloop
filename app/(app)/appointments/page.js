import Link from "next/link";
import { requireUser, getCurrentBrand } from "@/lib/auth";
import { query } from "@/lib/db";
import { dhakaToday, formatDate, formatTime } from "@/lib/domain";
import { updateAppointmentAction } from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Appointments — ConvertLoop" };

export default async function AppointmentsPage({ searchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const { brand } = await getCurrentBrand(user);
  if (!brand) {
    return (
      <>
        <div className="page-head"><h1>Appointments</h1></div>
        <div className="card">
          <p className="muted">Create a brand first.</p>
          <Link href="/brands" className="btn">Create a brand</Link>
        </div>
      </>
    );
  }

  const appointments = await query(
    `SELECT id, lead_id, name, phone, email, service,
            appt_date::text AS appt_date, appt_time, status, notes
     FROM appointments WHERE brand_id=$1
     ORDER BY appt_date DESC, appt_time DESC LIMIT 100`,
    [brand.id],
  );
  const today = dhakaToday();
  const upcoming = appointments.filter(
    (a) => a.appt_date >= today && ["booked", "confirmed"].includes(a.status),
  );
  const rest = appointments.filter((a) => !upcoming.includes(a));

  function renderTable(rows, emptyText) {
    return (
      <div className="table-wrap" style={{ marginBottom: "1.5rem" }}>
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Customer</th>
              <th>Service</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((a) => (
                <tr key={a.id}>
                  <td>
                    {formatDate(a.appt_date)}
                    <div className="muted small">{formatTime(a.appt_time)}</div>
                  </td>
                  <td>
                    {a.lead_id ? <Link href={`/leads/${a.lead_id}`}>{a.name}</Link> : a.name}
                    <div className="muted small">
                      {[a.phone, a.email].filter(Boolean).join(" · ")}
                    </div>
                    {a.notes ? <div className="small">{a.notes}</div> : null}
                  </td>
                  <td>{a.service || "—"}</td>
                  <td><span className={`badge ${a.status}`}>{a.status}</span></td>
                  <td>
                    <div className="actions-row" style={{ marginTop: 0 }}>
                      {a.status === "booked" ? (
                        <form action={updateAppointmentAction}>
                          <input type="hidden" name="id" value={a.id} />
                          <input type="hidden" name="status" value="confirmed" />
                          <button className="btn small-btn" type="submit">Confirm</button>
                        </form>
                      ) : null}
                      {["booked", "confirmed"].includes(a.status) ? (
                        <>
                          <form action={updateAppointmentAction}>
                            <input type="hidden" name="id" value={a.id} />
                            <input type="hidden" name="status" value="completed" />
                            <button className="btn secondary small-btn" type="submit">Complete</button>
                          </form>
                          <form action={updateAppointmentAction}>
                            <input type="hidden" name="id" value={a.id} />
                            <input type="hidden" name="status" value="cancelled" />
                            <button className="btn danger small-btn" type="submit">Cancel</button>
                          </form>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} className="muted">{emptyText}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Appointments — {brand.name}</h1>
          <p className="muted" style={{ margin: 0 }}>
            Booking page: <Link href={`/book/${brand.slug}`}>/book/{brand.slug}</Link>
          </p>
        </div>
      </div>
      {params?.notice ? <div className="notice">{params.notice}</div> : null}
      {params?.error ? <div className="error-box">{params.error}</div> : null}

      <h2 style={{ fontSize: "1.2rem" }}>Upcoming</h2>
      {renderTable(upcoming, "No upcoming appointments. Share your booking link to fill the calendar.")}
      <h2 style={{ fontSize: "1.2rem" }}>Past &amp; cancelled</h2>
      {renderTable(rest, "Nothing here yet.")}
    </>
  );
}
