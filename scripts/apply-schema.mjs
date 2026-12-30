import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(__dirname, "..", "supabase", "schema.sql"), "utf8");
const url = process.env.DATABASE_URL;

if (!url) {
  console.log(`
Starva Living — database setup

Option A (recommended): Supabase Dashboard → SQL Editor → paste and run:
  supabase/schema.sql

Option B: Set DATABASE_URL in .env then run:
  npm run db:setup

  DATABASE_URL format (Supabase → Settings → Database):
  postgresql://postgres.[ref]:[YOUR-PASSWORD]@aws-0-[region].pooler.supabase.com:6543/postgres
`);
  process.exit(0);
}

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
try {
  await client.connect();
  await client.query(sql);
  console.log("Schema applied successfully.");
} catch (e) {
  console.error("Schema failed:", e.message);
  process.exit(1);
} finally {
  await client.end();
}
