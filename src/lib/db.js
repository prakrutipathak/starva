import { sb } from "./api.js";
import { initMealPlan } from "./meals.js";

let cache = null;

const DEFAULT = {
  authMode: "legacy",
  tenantsTable: "tenants",
  passwordField: "password",
  tenantsSelect:
    "id,name,phone,email,room_id,username,rent_amount,join_date,is_active,created_at",
};

/** Detect Supabase schema (secure RPC + hashed passwords vs legacy). */
export async function detectDb() {
  if (cache) return cache;

  let authMode = "secure";
  try {
    await sb.rpc("verify_app_user_login", {
      p_username: "__probe__",
      p_password: "__probe__",
      p_role: "owner",
    });
  } catch (e) {
    if (String(e.message).includes("[404]")) authMode = "legacy";
  }

  let tenantsTable = "tenants_safe";
  try {
    await sb.get("tenants_safe", "select=id&limit=0");
  } catch {
    tenantsTable = "tenants";
  }

  let passwordField = "password_hash";
  try {
    await sb.get("tenants", "select=password_hash&limit=0");
  } catch {
    passwordField = "password";
  }

  let tenantsSelect =
    "id,name,phone,email,room_id,username,rent_amount,join_date,is_active,created_at";
  try {
    await sb.get("tenants", "select=meals_included&limit=0");
    tenantsSelect =
      "id,name,phone,email,room_id,username,rent_amount,join_date,is_active,meals_included,created_at";
  } catch {
    /* column missing until migration */
  }

  await initMealPlan();

  cache = {
    authMode,
    tenantsTable,
    passwordField,
    tenantsSelect,
  };
  return cache;
}

export function clearDbCache() {
  cache = null;
}

export async function initDb() {
  return detectDb();
}

export function getDb() {
  return cache || DEFAULT;
}

export function tenantPasswordPayload(plain, passwordField, hashFn) {
  if (!plain?.trim()) return {};
  if (passwordField === "password_hash") return { password_hash: hashFn(plain) };
  return { password: plain };
}
