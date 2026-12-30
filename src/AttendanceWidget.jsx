import { useState, useEffect, useCallback } from "react";
import { sb } from "./lib/api.js";
import { sess, login } from "./lib/auth.js";
import { initDb, getDb } from "./lib/db.js";
import { today } from "./lib/utils.js";
import { hasMeals } from "./lib/meals.js";

const T = {
  bg: "#07111f",
  s1: "#0d1f38",
  border: "#1a3366",
  acc: "#f97316",
  tx: "#dce7f7",
  mu: "#5e7aab",
  gr: "#10b981",
  gD: "rgba(16,185,129,0.12)",
  re: "#ef4444",
  rD: "rgba(239,68,68,0.12)",
};

function injectWidgetCSS() {
  if (document.getElementById("sl-widget-css")) return;
  const s = document.createElement("style");
  s.id = "sl-widget-css";
  s.textContent = `html,body{margin:0;min-height:100vh;background:${T.bg};color:${T.tx};font-family:'DM Sans',system-ui,sans-serif}`;
  document.head.appendChild(s);
}

function WidgetMeals({ tenant }) {
  const [amap, setAmap] = useState({});
  const [tog, setTog] = useState({});
  const date = today();

  const load = useCallback(async () => {
    const rows = await sb.get("attendance", `select=meal,status&tenant_id=eq.${tenant.id}&date=eq.${date}`);
    const m = {};
    rows.forEach((a) => {
      m[a.meal] = a.status;
    });
    setAmap(m);
  }, [tenant.id, date]);

  useEffect(() => {
    load();
  }, [load]);

  const get = (m) => amap[m] ?? "present";
  const toggle = async (m) => {
    const c = get(m);
    const next = c === "present" ? "absent" : "present";
    setTog((p) => ({ ...p, [m]: true }));
    setAmap((p) => ({ ...p, [m]: next }));
    try {
      await sb.upsert(
        "attendance",
        { tenant_id: tenant.id, date, meal: m, status: next, updated_at: new Date().toISOString() },
        "tenant_id,date,meal"
      );
    } catch (ex) {
      setAmap((p) => ({ ...p, [m]: c }));
      alert(ex.message);
    }
    setTog((p) => ({ ...p, [m]: false }));
  };

  return (
    <div style={{ padding: 16, maxWidth: 420, margin: "0 auto" }}>
      <div style={{ textAlign: "center", marginBottom: 20 }}>
        <div style={{ fontFamily: "Syne,sans-serif", fontWeight: 800, fontSize: 22 }}>
          Today&apos;s Meals
        </div>
        <div style={{ color: T.mu, fontSize: 13, marginTop: 4 }}>{tenant.name} · {date}</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        {[
          { m: "lunch", icon: "🍛", label: "Lunch" },
          { m: "dinner", icon: "🍽️", label: "Dinner" },
        ].map(({ m, icon, label }) => {
          const isP = get(m) === "present";
          return (
            <button
              key={m}
              type="button"
              disabled={tog[m]}
              onClick={() => toggle(m)}
              style={{
                background: isP ? T.gD : T.rD,
                border: `2px solid ${isP ? T.gr : T.re}`,
                borderRadius: 16,
                padding: "24px 12px",
                textAlign: "center",
                cursor: tog[m] ? "wait" : "pointer",
                color: T.tx,
              }}
            >
              <div style={{ fontSize: 40 }}>{tog[m] ? "⏳" : icon}</div>
              <div style={{ fontFamily: "Syne,sans-serif", fontWeight: 800, fontSize: 16, marginTop: 8 }}>
                {label}
              </div>
              <div
                style={{
                  fontFamily: "Syne,sans-serif",
                  fontWeight: 800,
                  fontSize: 18,
                  color: isP ? T.gr : T.re,
                  marginTop: 6,
                }}
              >
                {isP ? "Present" : "Absent"}
              </div>
              <div style={{ fontSize: 11, color: T.mu, marginTop: 8 }}>Tap to toggle</div>
            </button>
          );
        })}
      </div>
      <p style={{ textAlign: "center", fontSize: 12, color: T.mu, marginTop: 20 }}>
        Add this page to your home screen for quick access.
      </p>
    </div>
  );
}

function WidgetLogin({ onLogin }) {
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [err, setErr] = useState("");
  const [ld, setLd] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setLd(true);
    setErr("");
    try {
      const s = await login("tenant", user, pass);
      sess.set(s);
      onLogin(s);
    } catch (ex) {
      setErr(ex.message);
    }
    setLd(false);
  };

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <form onSubmit={submit} style={{ width: "100%", maxWidth: 360, background: T.s1, padding: 24, borderRadius: 16, border: `1px solid ${T.border}` }}>
        <div style={{ fontFamily: "Syne,sans-serif", fontWeight: 800, fontSize: 20, marginBottom: 16, textAlign: "center" }}>
          Meal Widget
        </div>
        <input
          required
          value={user}
          onChange={(e) => setUser(e.target.value)}
          placeholder="Username"
          style={{ width: "100%", padding: 10, marginBottom: 12, background: T.bg, border: `1px solid ${T.border}`, borderRadius: 8, color: T.tx }}
        />
        <input
          required
          type="password"
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          placeholder="Password"
          style={{ width: "100%", padding: 10, marginBottom: 12, background: T.bg, border: `1px solid ${T.border}`, borderRadius: 8, color: T.tx }}
        />
        {err && <div style={{ color: T.re, fontSize: 13, marginBottom: 12 }}>{err}</div>}
        <button
          type="submit"
          disabled={ld}
          style={{ width: "100%", padding: 12, background: T.acc, color: "#fff", border: "none", borderRadius: 8, fontWeight: 700 }}
        >
          {ld ? "…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

export default function AttendanceWidget() {
  const [user, setUser] = useState(null);
  const [tenant, setTenant] = useState(null);
  const [boot, setBoot] = useState(true);

  useEffect(() => {
    injectWidgetCSS();
    initDb().finally(() => {
      const s = sess.get();
      if (s?.type === "tenant") setUser(s);
      setBoot(false);
    });
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    const { tenantsTable, tenantsSelect } = getDb();
    sb.get(tenantsTable, `select=${tenantsSelect}&id=eq.${user.id}&is_active=eq.true`).then((rows) => {
      if (rows[0]) setTenant(rows[0]);
    });
  }, [user]);

  if (boot) return <div style={{ padding: 40, textAlign: "center", color: T.mu }}>Loading…</div>;
  if (!user) return <WidgetLogin onLogin={setUser} />;
  if (!tenant) return <div style={{ padding: 40, color: T.re }}>Tenant not found.</div>;
  if (!hasMeals(tenant)) {
    return (
      <div style={{ padding: 24, maxWidth: 420, margin: "0 auto", textAlign: "center" }}>
        <div style={{ fontFamily: "Syne,sans-serif", fontWeight: 800, fontSize: 20, marginBottom: 12 }}>
          Without food plan
        </div>
        <p style={{ color: T.mu, fontSize: 14, lineHeight: 1.6 }}>
          Meal present/absent is not available for your account. Contact the owner if you need meals.
        </p>
      </div>
    );
  }
  return <WidgetMeals tenant={tenant} />;
}
