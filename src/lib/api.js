const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!URL || !KEY) {
  console.warn("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env");
}

const HDR = {
  "Content-Type": "application/json",
  apikey: KEY,
  Authorization: `Bearer ${KEY}`,
  Prefer: "return=representation",
};

export const sb = {
  async get(table, qs = "select=*") {
    const r = await fetch(`${URL}/${table}?${qs}`, { headers: HDR });
    const body = await r.text();
    if (!r.ok) throw new Error(`[${r.status}] ${body}`);
    return JSON.parse(body);
  },
  async post(table, data) {
    const r = await fetch(`${URL}/${table}`, { method: "POST", headers: HDR, body: JSON.stringify(data) });
    const body = await r.text();
    if (!r.ok) throw new Error(`[${r.status}] ${body}`);
    const j = JSON.parse(body);
    return Array.isArray(j) ? j[0] : j;
  },
  async patch(table, filter, data) {
    const r = await fetch(`${URL}/${table}?${filter}`, { method: "PATCH", headers: HDR, body: JSON.stringify(data) });
    const body = await r.text();
    if (!r.ok) throw new Error(`[${r.status}] ${body}`);
    return JSON.parse(body);
  },
  async del(table, filter) {
    if (!filter) throw new Error("Filter required for delete");
    const r = await fetch(`${URL}/${table}?${filter}`, {
      method: "DELETE",
      headers: { ...HDR, Prefer: "return=minimal" },
    });
    if (!r.ok && r.status !== 204) {
      const body = await r.text();
      let msg = body;
      try {
        const j = JSON.parse(body);
        msg = j.message || j.details || j.hint || body;
      } catch {}
      if (r.status === 409 || /foreign key|violates/i.test(msg)) {
        throw new Error("Cannot delete — remove linked records first (e.g. tenants in room).");
      }
      throw new Error(`Delete failed [${r.status}]: ${msg}`);
    }
  },
  async upsert(table, data, onConflict) {
    const body = Array.isArray(data) ? data : [data];
    const r = await fetch(`${URL}/${table}?on_conflict=${onConflict}`, {
      method: "POST",
      headers: { ...HDR, Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(body),
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`[${r.status}] ${txt}`);
    return JSON.parse(txt);
  },
  async rpc(fn, args = {}) {
    const r = await fetch(`${URL}/rpc/${fn}`, { method: "POST", headers: HDR, body: JSON.stringify(args) });
    const body = await r.text();
    if (!r.ok) throw new Error(`[${r.status}] ${body}`);
    return body ? JSON.parse(body) : null;
  },
};

export async function audit(actor, action, details = {}) {
  try {
    await sb.post("audit_log", {
      actor_type: actor?.type || "unknown",
      actor_id: String(actor?.id || ""),
      action,
      details,
    });
  } catch {
    /* non-blocking */
  }
}
