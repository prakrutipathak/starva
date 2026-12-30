/**
 * Quick Supabase health check. Run: node scripts/check-db.mjs
 * Loads .env manually (no Vite).
 */
import { readFileSync, existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m) process.env[m[1].trim()] = m[2].trim();
  }
}

const URL = process.env.VITE_SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_ANON_KEY;
if (!URL || !KEY) {
  console.error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env");
  process.exit(1);
}

const hdr = {
  apikey: KEY,
  Authorization: `Bearer ${KEY}`,
  "Content-Type": "application/json",
};

async function get(path) {
  const r = await fetch(`${URL}/${path}`, { headers: hdr });
  return { ok: r.ok, status: r.status, body: await r.text() };
}

async function rpc(fn, args) {
  const r = await fetch(`${URL}/rpc/${fn}`, {
    method: "POST",
    headers: hdr,
    body: JSON.stringify(args),
  });
  return { ok: r.ok, status: r.status, body: await r.text() };
}

console.log("\nStarva Living — database check\n");

const tables = ["rooms", "tenants", "rent_records", "settings", "audit_log", "tenants_safe"];
for (const t of tables) {
  const qs = t === "settings" ? "select=key&limit=0" : "select=id&limit=0";
  const { status } = await get(`${t}?${qs}`);
  console.log(`  ${t.padEnd(14)} ${status === 200 ? "OK" : status}`);
}

// Optional login probe. Set CHECK_USERNAME / CHECK_PASSWORD in .env to test the
// secure-auth RPC. No credentials are hardcoded here.
const CHK_USER = process.env.CHECK_USERNAME || "admin";
const CHK_PASS = process.env.CHECK_PASSWORD;
let login = { status: 0 };
if (CHK_PASS) {
  login = await rpc("verify_app_user_login", {
    p_username: CHK_USER,
    p_password: CHK_PASS,
    p_role: "owner",
  });
  console.log(`  login RPC      ${login.status === 200 ? "OK (secure auth)" : login.status + " — check CHECK_PASSWORD / run supabase/schema.sql"}`);
} else {
  console.log("  login RPC      skipped (set CHECK_PASSWORD in .env to test)");
}

const users = await get("app_users?select=username,password,password_hash&limit=1");
if (users.body.includes('"password":')) {
  console.log("\n  ⚠ Legacy plain-text passwords detected. Apply schema.sql to fix.\n");
} else if (login.status === 200) {
  console.log("\n  ✓ Secure schema ready.\n");
} else {
  console.log("\n");
}
