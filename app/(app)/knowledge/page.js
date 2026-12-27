import Link from "next/link";
import { requireUser, getCurrentBrand } from "@/lib/auth";
import { query } from "@/lib/db";
import {
  createServiceAction,
  updateServiceAction,
  deleteServiceAction,
  createFaqAction,
  updateFaqAction,
  deleteFaqAction,
} from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Services & FAQs — ConvertLoop" };

export default async function KnowledgePage({ searchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const { brand } = await getCurrentBrand(user);
  if (!brand) {
    return (
      <>
        <div className="page-head"><h1>Services &amp; FAQs</h1></div>
        <div className="card">
          <p className="muted">Create a brand first.</p>
          <Link href="/brands" className="btn">Create a brand</Link>
        </div>
      </>
    );
  }

  const [services, faqs] = await Promise.all([
    query("SELECT * FROM services WHERE brand_id=$1 ORDER BY sort_order, id", [brand.id]),
    query("SELECT * FROM faqs WHERE brand_id=$1 ORDER BY sort_order, id", [brand.id]),
  ]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Services &amp; FAQs — {brand.name}</h1>
          <p className="muted" style={{ margin: 0 }}>
            Services appear as choices in the chat. FAQs power instant answers
            (and AI context, if you added your own AI key).
          </p>
        </div>
      </div>
      {params?.notice ? <div className="notice">{params.notice}</div> : null}
      {params?.error ? <div className="error-box">{params.error}</div> : null}

      <h2 style={{ fontSize: "1.25rem" }}>Services / offers</h2>
      {services.map((s) => (
        <div className="card" key={s.id} style={{ marginBottom: "1rem" }}>
          <form action={updateServiceAction}>
            <input type="hidden" name="id" value={s.id} />
            <div className="form-grid">
              <div className="field">
                <label htmlFor={`svc-name-${s.id}`}>Service name</label>
                <input id={`svc-name-${s.id}`} name="name" required defaultValue={s.name} />
              </div>
              <div className="field">
                <label htmlFor={`svc-price-${s.id}`}>Price hint</label>
                <input id={`svc-price-${s.id}`} name="price_hint" defaultValue={s.price_hint} placeholder="e.g. From ৳1,500" />
              </div>
            </div>
            <div className="field">
              <label htmlFor={`svc-desc-${s.id}`}>Description</label>
              <textarea id={`svc-desc-${s.id}`} name="description" defaultValue={s.description} style={{ minHeight: 60 }} />
            </div>
            <div className="checkbox-row" style={{ marginBottom: "0.75rem" }}>
              <input id={`svc-active-${s.id}`} name="active" type="checkbox" defaultChecked={s.active} />
              <label htmlFor={`svc-active-${s.id}`}>Active (shown in chat &amp; booking)</label>
            </div>
            <button className="btn secondary small-btn" type="submit">Save service</button>
          </form>
          <form action={deleteServiceAction} style={{ marginTop: "0.6rem" }}>
            <input type="hidden" name="id" value={s.id} />
            <button className="btn danger small-btn" type="submit">Delete service</button>
          </form>
        </div>
      ))}
      <div className="card" style={{ marginBottom: "2rem" }}>
        <h3>Add a service</h3>
        <form action={createServiceAction}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="new-svc-name">Service name</label>
              <input id="new-svc-name" name="name" required />
            </div>
            <div className="field">
              <label htmlFor="new-svc-price">Price hint</label>
              <input id="new-svc-price" name="price_hint" placeholder="e.g. From ৳1,500" />
            </div>
          </div>
          <div className="field">
            <label htmlFor="new-svc-desc">Description</label>
            <textarea id="new-svc-desc" name="description" style={{ minHeight: 60 }} />
          </div>
          <button className="btn" type="submit">Add service</button>
        </form>
      </div>

      <h2 style={{ fontSize: "1.25rem" }}>Knowledge base (FAQs)</h2>
      {faqs.map((f) => (
        <div className="card" key={f.id} style={{ marginBottom: "1rem" }}>
          <form action={updateFaqAction}>
            <input type="hidden" name="id" value={f.id} />
            <div className="field">
              <label htmlFor={`faq-q-${f.id}`}>Question</label>
              <input id={`faq-q-${f.id}`} name="question" required defaultValue={f.question} />
            </div>
            <div className="field">
              <label htmlFor={`faq-a-${f.id}`}>Answer</label>
              <textarea id={`faq-a-${f.id}`} name="answer" required defaultValue={f.answer} style={{ minHeight: 70 }} />
            </div>
            <div className="field">
              <label htmlFor={`faq-k-${f.id}`}>Keywords (help matching, space separated)</label>
              <input id={`faq-k-${f.id}`} name="keywords" defaultValue={f.keywords} />
            </div>
            <button className="btn secondary small-btn" type="submit">Save FAQ</button>
          </form>
          <form action={deleteFaqAction} style={{ marginTop: "0.6rem" }}>
            <input type="hidden" name="id" value={f.id} />
            <button className="btn danger small-btn" type="submit">Delete FAQ</button>
          </form>
        </div>
      ))}
      <div className="card">
        <h3>Add an FAQ</h3>
        <form action={createFaqAction}>
          <div className="field">
            <label htmlFor="new-faq-q">Question</label>
            <input id="new-faq-q" name="question" required placeholder="e.g. How much does it cost?" />
          </div>
          <div className="field">
            <label htmlFor="new-faq-a">Answer</label>
            <textarea id="new-faq-a" name="answer" required style={{ minHeight: 70 }} />
          </div>
          <div className="field">
            <label htmlFor="new-faq-k">Keywords</label>
            <input id="new-faq-k" name="keywords" placeholder="cost price charge" />
          </div>
          <button className="btn" type="submit">Add FAQ</button>
        </form>
      </div>
    </>
  );
}
