import Link from "next/link";
import { requireUser, getCurrentBrand } from "@/lib/auth";
import { PLANS } from "@/lib/domain";
import { logoutAction, switchBrandAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }) {
  const user = await requireUser();
  const { brand, brands } = await getCurrentBrand(user);
  return (
    <div className="shell">
      <aside className="sidebar">
        <Link href="/dashboard" className="logo">
          Convert<span>Loop</span>
        </Link>

        <div className="brand-switcher">
          <span className="label">Brand</span>
          {brands.map((b) => (
            <form key={b.id} action={switchBrandAction}>
              <input type="hidden" name="brand_id" value={b.id} />
              <button type="submit" className={brand && b.id === brand.id ? "active" : ""}>
                {b.name}
              </button>
            </form>
          ))}
          <Link href="/brands" className="small">
            + Manage brands
          </Link>
        </div>

        <nav>
          <Link href="/dashboard">Dashboard</Link>
          <Link href="/leads">Leads</Link>
          <Link href="/appointments">Appointments</Link>
          <Link href="/automation">Automation</Link>
          <Link href="/knowledge">Services &amp; FAQs</Link>
          <Link href="/brands">Brands</Link>
          <Link href="/settings">Settings</Link>
        </nav>

        <div className="user-box">
          <div className="name">{user.agency_name || user.name || user.email}</div>
          <div>
            {user.email} · {PLANS[user.plan]?.label || user.plan} plan
          </div>
          <form action={logoutAction} style={{ marginTop: "0.6rem" }}>
            <button className="btn secondary small-btn" type="submit">
              Log out
            </button>
          </form>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
