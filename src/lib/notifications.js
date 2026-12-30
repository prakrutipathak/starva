import { sb } from "./api.js";
import { fmtCur } from "./utils.js";
import {
  sendSmsToTenants,
  fetchTenantsByIds,
  fetchTenantsByRentMonth,
  formatSmsMessage,
  summarizeSmsResult,
} from "./sms.js";

const SETTINGS_KEY = "app_notifications";
const MAX_PER_TENANT = 80;

let storeMode = null;

async function detectStore() {
  if (storeMode) return storeMode;
  try {
    await sb.get("notifications", "select=id&limit=0");
    storeMode = "table";
  } catch (e) {
    storeMode = String(e.message).includes("[404]") ? "settings" : "table";
    if (storeMode === "table") throw e;
  }
  return storeMode;
}

export async function notificationsReady() {
  await detectStore();
  return storeMode === "table";
}

export function notificationsSetupHint() {
  return "Deploy SMS: supabase functions deploy send-sms (see README → SMS).";
}

function newId() {
  return crypto.randomUUID?.() || `n-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

async function loadBlob() {
  const rows = await sb.get("settings", `select=value&key=eq.${SETTINGS_KEY}`);
  if (!rows.length) return {};
  try {
    return JSON.parse(rows[0].value);
  } catch {
    return {};
  }
}

async function saveBlob(data) {
  const value = JSON.stringify(data);
  const rows = await sb.get("settings", `select=key&key=eq.${SETTINGS_KEY}`);
  if (rows.length) {
    await sb.patch("settings", `key=eq.${SETTINGS_KEY}`, { value });
  } else {
    await sb.post("settings", { key: SETTINGS_KEY, value });
  }
}

function pushToBlob(blob, tenantId, item) {
  const list = blob[tenantId] || [];
  list.unshift(item);
  blob[tenantId] = list.slice(0, MAX_PER_TENANT);
  return blob;
}

/** Send SMS + optional in-app copy for audit */
async function deliverToTenants(tenants, title, body, type = "general") {
  const smsText = formatSmsMessage(title, body);
  const smsResult = await sendSmsToTenants(tenants, smsText);

  try {
    const mode = await detectStore();
    if (mode === "table") {
      await Promise.all(
        tenants.map((t) =>
          sb.post("notifications", { tenant_id: t.id, title, body, type })
        )
      );
    } else {
      const blob = await loadBlob();
      for (const t of tenants) {
        pushToBlob(blob, t.id, {
          id: newId(),
          tenant_id: t.id,
          title,
          body,
          type,
          read_at: null,
          created_at: new Date().toISOString(),
        });
      }
      await saveBlob(blob);
    }
  } catch {
    /* in-app log optional */
  }

  return smsResult;
}

/* ─── In-app list (tenant bell) ─── */

export async function fetchNotifications(tenantId, limit = 50) {
  const mode = await detectStore();
  if (mode === "table") {
    return sb.get(
      "notifications",
      `select=*&tenant_id=eq.${tenantId}&order=created_at.desc&limit=${limit}`
    );
  }
  const blob = await loadBlob();
  return (blob[tenantId] || []).slice(0, limit);
}

export async function countUnread(tenantId) {
  const mode = await detectStore();
  if (mode === "table") {
    const rows = await sb.get(
      "notifications",
      `select=id&tenant_id=eq.${tenantId}&read_at=is.null&limit=100`
    );
    return rows.length;
  }
  const blob = await loadBlob();
  return (blob[tenantId] || []).filter((n) => !n.read_at).length;
}

export async function markRead(id) {
  const mode = await detectStore();
  if (mode === "table") {
    await sb.patch("notifications", `id=eq.${id}`, { read_at: new Date().toISOString() });
    return;
  }
  const blob = await loadBlob();
  for (const tid of Object.keys(blob)) {
    const row = blob[tid].find((n) => n.id === id);
    if (row) {
      row.read_at = new Date().toISOString();
      await saveBlob(blob);
      return;
    }
  }
}

export async function markAllRead(tenantId) {
  const mode = await detectStore();
  const now = new Date().toISOString();
  if (mode === "table") {
    await sb.patch("notifications", `tenant_id=eq.${tenantId}&read_at=is.null`, { read_at: now });
    return;
  }
  const blob = await loadBlob();
  (blob[tenantId] || []).forEach((n) => {
    n.read_at = now;
  });
  await saveBlob(blob);
}

/* ─── Reminders (SMS primary) ─── */

/** @returns SMS send summary */
export async function sendNotifications({ tenantIds, title, body, type = "general" }) {
  if (!tenantIds?.length) return { sent: 0, skipped: 0, failed: [] };
  const tenants = await fetchTenantsByIds(tenantIds);
  return deliverToTenants(tenants, title, body, type);
}

export async function notifyRentGenerated(month, tenants, recordsByTenant) {
  const results = { sent: 0, skipped: 0, failed: [] };
  for (const t of tenants) {
    const total = recordsByTenant.get(t.id);
    const title = `Rent bill — ${month}`;
    const body =
      total != null
        ? `Your rent is ${fmtCur(total)}. Please pay via the app.`
        : `Your rent for ${month} is ready. Open the app to view.`;
    const one = await deliverToTenants([t], title, body, "rent_generated");
    results.sent += one.sent;
    results.skipped += one.skipped;
    results.failed.push(...one.failed);
  }
  return results;
}

export async function notifyRentPending(month) {
  const { tenants, records } = await fetchTenantsByRentMonth(month);
  if (!records.length) return { sent: 0, skipped: 0, failed: [] };

  const byTenant = new Map(records.map((r) => [r.tenant_id, r.total]));
  const results = { sent: 0, skipped: 0, failed: [] };

  for (const t of tenants) {
    const total = byTenant.get(t.id);
    const title = "Rent payment pending";
    const body = `Your rent for ${month} (${fmtCur(total)}) is unpaid. Please pay soon.`;
    const one = await deliverToTenants([t], title, body, "rent_pending");
    results.sent += one.sent;
    results.skipped += one.skipped;
    results.failed.push(...one.failed);
  }
  return results;
}

export { summarizeSmsResult };
