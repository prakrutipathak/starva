import { getDb } from "./db.js";
import { sb } from "./api.js";

const FN_BASE = () =>
  (import.meta.env.VITE_SUPABASE_URL || "").replace(/\/rest\/v1\/?$/, "");

function headers() {
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  return {
    "Content-Type": "application/json",
    apikey: key,
    Authorization: `Bearer ${key}`,
  };
}

/** Indian & international → E.164 digits only (no +), e.g. 919876543210 */
export function normalizePhone(phone) {
  if (!phone) return null;
  let d = String(phone).replace(/\D/g, "");
  if (d.length === 10) d = `91${d}`;
  if (d.length === 11 && d.startsWith("0")) d = `91${d.slice(1)}`;
  if (d.length < 11 || d.length > 15) return null;
  return d;
}

export function formatSmsMessage(title, body) {
  const t = (title || "").trim();
  const b = (body || "").trim();
  if (t && b) return `${t}: ${b}`;
  return t || b || "";
}

/**
 * Send one SMS via Supabase Edge Function (Twilio / MSG91 / Fast2SMS).
 * @returns {{ ok: boolean, error?: string }}
 */
export async function sendSms(phone, message) {
  const to = normalizePhone(phone);
  const text = (message || "").trim();
  if (!to) return { ok: false, error: "Invalid phone number" };
  if (!text) return { ok: false, error: "Empty message" };
  if (text.length > 480) return { ok: false, error: "Message too long for SMS" };

  const base = FN_BASE();
  if (!base) return { ok: false, error: "Missing VITE_SUPABASE_URL in .env" };

  try {
    const r = await fetch(`${base}/functions/v1/send-sms`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ phone: to, message: text }),
    });
    const body = await r.text();
    let data = {};
    try {
      data = body ? JSON.parse(body) : {};
    } catch {}
    if (!r.ok) {
      const err =
        data.error ||
        (r.status === 404
          ? "SMS service not deployed. See README → SMS setup."
          : body || `SMS failed [${r.status}]`);
      return { ok: false, error: err };
    }
    return { ok: true, ...data };
  } catch (e) {
    return { ok: false, error: e.message || "Network error sending SMS" };
  }
}

/**
 * @param {{ id: string, name?: string, phone?: string }[]} tenants
 * @returns {{ sent: number, skipped: number, failed: { name: string, reason: string }[] }}
 */
export async function sendSmsToTenants(tenants, message) {
  const result = { sent: 0, skipped: 0, failed: [] };
  const text = (message || "").trim();
  if (!text) throw new Error("Message is required.");

  for (const t of tenants) {
    const phone = normalizePhone(t.phone);
    if (!phone) {
      result.skipped += 1;
      result.failed.push({
        name: t.name || t.id,
        reason: t.phone ? "Invalid phone number" : "No phone on file",
      });
      continue;
    }
    const r = await sendSms(phone, text);
    if (r.ok) result.sent += 1;
    else {
      result.failed.push({ name: t.name || t.id, reason: r.error || "Send failed" });
    }
  }
  return result;
}

export async function fetchTenantsByIds(tenantIds) {
  if (!tenantIds?.length) return [];
  const { tenantsTable } = getDb();
  const list = tenantIds.join(",");
  return sb.get(tenantsTable, `select=id,name,phone&id=in.(${list})`);
}

export async function fetchTenantsByRentMonth(month) {
  const records = await sb.get(
    "rent_records",
    `select=tenant_id,total&month=eq.${month}&admin_verified=eq.false&tenant_paid=eq.false`
  );
  if (!records.length) return { tenants: [], records: [] };
  const ids = [...new Set(records.map((r) => r.tenant_id))];
  const { tenantsTable } = getDb();
  const tenants = await sb.get(tenantsTable, `select=id,name,phone&id=in.(${ids.join(",")})`);
  const byId = new Map(tenants.map((t) => [t.id, t]));
  return {
    records,
    tenants: ids.map((id) => byId.get(id)).filter(Boolean),
  };
}

export function summarizeSmsResult(result) {
  const parts = [];
  if (result.sent) parts.push(`${result.sent} SMS sent`);
  if (result.skipped) parts.push(`${result.skipped} skipped (no valid phone)`);
  if (result.failed.length) parts.push(`${result.failed.length} failed`);
  return parts.join(", ") || "Nothing sent";
}
