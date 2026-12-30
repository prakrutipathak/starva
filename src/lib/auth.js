import bcrypt from "bcryptjs";
import { sb } from "./api.js";
import { detectDb } from "./db.js";

export const SK = "sl_v7";
const LOGIN_MAX = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map();

export function hashPassword(plain) {
  return bcrypt.hashSync(plain, 10);
}

export const sess = {
  get() {
    try {
      const v = localStorage.getItem(SK);
      if (!v) return null;
      const s = JSON.parse(v);
      return s && Date.now() - s.ts < 30 * 864e5 ? s : null;
    } catch {
      return null;
    }
  },
  set(v) {
    try {
      localStorage.setItem(SK, JSON.stringify({ ...v, ts: Date.now() }));
    } catch {}
  },
  del() {
    try {
      localStorage.removeItem(SK);
    } catch {}
  },
};

function checkRateLimit(key) {
  const now = Date.now();
  let rec = attempts.get(key);
  if (!rec || now - rec.start > LOGIN_WINDOW_MS) {
    rec = { start: now, count: 0 };
    attempts.set(key, rec);
  }
  rec.count += 1;
  if (rec.count > LOGIN_MAX) {
    const wait = Math.ceil((LOGIN_WINDOW_MS - (now - rec.start)) / 60000);
    throw new Error(`Too many attempts. Try again in ${wait} minute(s).`);
  }
}

export function clearLoginAttempts(key) {
  attempts.delete(key);
}

function enc(v) {
  return encodeURIComponent(v.trim());
}

async function loginLegacy(role, username, password) {
  const u = username.trim();
  if (role === "owner" || role === "cook") {
    const rows = await sb.get(
      "app_users",
      `select=id,username,role,password&username=eq.${enc(u)}&role=eq.${role}`
    );
    const row = rows?.[0];
    if (!row || row.password !== password) throw new Error("Invalid username or password.");
    return { type: role, id: row.id, username: row.username };
  }
  const rows = await sb.get(
    "tenants",
    `select=id,username,password&username=eq.${enc(u)}&is_active=eq.true`
  );
  const row = rows?.[0];
  if (!row || row.password !== password) throw new Error("Invalid username or password.");
  return { type: "tenant", id: row.id, username: row.username };
}

export async function login(role, username, password) {
  const key = `${role}:${username.trim().toLowerCase()}`;
  checkRateLimit(key);

  const db = await detectDb();
  let result;

  if (db.authMode === "secure") {
    if (role === "owner" || role === "cook") {
      const rows = await sb.rpc("verify_app_user_login", {
        p_username: username.trim(),
        p_password: password,
        p_role: role,
      });
      if (!rows?.length) throw new Error("Invalid username or password.");
      result = { type: role, id: rows[0].id, username: rows[0].username };
    } else {
      const rows = await sb.rpc("verify_tenant_login", {
        p_username: username.trim(),
        p_password: password,
      });
      if (!rows?.length) throw new Error("Invalid username or password.");
      result = { type: "tenant", id: rows[0].id, username: rows[0].username };
    }
  } else {
    result = await loginLegacy(role, username, password);
    if (import.meta.env.DEV) {
      console.warn(
        "[Starva] Legacy auth active. Run supabase/schema.sql in Supabase SQL Editor for secure login."
      );
    }
  }

  clearLoginAttempts(key);
  return result;
}

export async function changeAppUserPassword(role, newPassword) {
  const db = await detectDb();
  if (db.authMode === "secure") {
    await sb.rpc("update_app_user_password", { p_role: role, p_new_password: newPassword });
    return;
  }
  await sb.patch("app_users", `role=eq.${role}`, { password: newPassword });
}

export async function changeTenantPassword(tenantId, oldPassword, newPassword) {
  const db = await detectDb();
  if (db.authMode === "secure") {
    const ok = await sb.rpc("update_tenant_password", {
      p_tenant_id: tenantId,
      p_old_password: oldPassword,
      p_new_password: newPassword,
    });
    if (!ok) throw new Error("Current password is incorrect.");
    return;
  }
  const rows = await sb.get(
    "tenants",
    `select=id,password&id=eq.${tenantId}`
  );
  if (!rows?.[0] || rows[0].password !== oldPassword) {
    throw new Error("Current password is incorrect.");
  }
  const patch =
    db.passwordField === "password_hash"
      ? { password_hash: hashPassword(newPassword) }
      : { password: newPassword };
  await sb.patch("tenants", `id=eq.${tenantId}`, patch);
}
