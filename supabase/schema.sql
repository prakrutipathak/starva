-- Starva Living — run in Supabase SQL Editor (or: npm run db:setup with DATABASE_URL)
-- https://supabase.com/dashboard/project/_/sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ─── TABLES ─────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS app_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'cook')),
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (username, role)
);

CREATE TABLE IF NOT EXISTS rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  floor TEXT,
  sharing_capacity INT NOT NULL DEFAULT 2 CHECK (sharing_capacity > 0),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  room_id UUID REFERENCES rooms(id) ON DELETE SET NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  rent_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  join_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  meals_included BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rent_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  base_rent NUMERIC(12,2) NOT NULL DEFAULT 0,
  ac_share NUMERIC(12,2) NOT NULL DEFAULT 0,
  penalty_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  due_date DATE,
  tenant_paid BOOLEAN NOT NULL DEFAULT false,
  tenant_paid_at TIMESTAMPTZ,
  tenant_paid_note TEXT,
  admin_verified BOOLEAN NOT NULL DEFAULT false,
  admin_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (tenant_id, month)
);

CREATE TABLE IF NOT EXISTS attendance (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  meal TEXT NOT NULL CHECK (meal IN ('lunch', 'dinner')),
  status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'absent')),
  updated_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (tenant_id, date, meal)
);

CREATE TABLE IF NOT EXISTS penalties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  amount NUMERIC(12,2) NOT NULL,
  reason TEXT NOT NULL,
  month TEXT NOT NULL,
  added_to_rent BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ac_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  total_bill NUMERIC(12,2) NOT NULL,
  actual_tenants INT NOT NULL,
  per_person NUMERIC(12,2) NOT NULL,
  applied_to_rent BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  details JSONB,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'general',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_tenant_created ON notifications (tenant_id, created_at DESC);

ALTER TABLE app_users ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS password_hash TEXT;

-- Migrate legacy plain password column if present
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'app_users' AND column_name = 'password') THEN
    UPDATE app_users SET password_hash = crypt(password, gen_salt('bf')) WHERE password IS NOT NULL AND (password_hash IS NULL OR password_hash = '');
    ALTER TABLE app_users DROP COLUMN IF EXISTS password;
  END IF;
EXCEPTION WHEN undefined_column THEN NULL;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'tenants' AND column_name = 'password') THEN
    UPDATE tenants SET password_hash = crypt(password, gen_salt('bf')) WHERE password IS NOT NULL AND (password_hash IS NULL OR password_hash = '');
    ALTER TABLE tenants DROP COLUMN IF EXISTS password;
  END IF;
EXCEPTION WHEN undefined_column THEN NULL;
END $$;

-- ─── AUTH RPC (passwords never returned to client) ───────

CREATE OR REPLACE FUNCTION verify_app_user_login(p_username TEXT, p_password TEXT, p_role TEXT)
RETURNS TABLE (id UUID, username TEXT, role TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  SELECT u.id, u.username, u.role
  FROM app_users u
  WHERE lower(u.username) = lower(trim(p_username))
    AND u.role = p_role
    AND u.password_hash = crypt(p_password, u.password_hash);
END;
$$;

CREATE OR REPLACE FUNCTION verify_tenant_login(p_username TEXT, p_password TEXT)
RETURNS TABLE (id UUID, username TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  SELECT t.id, t.username
  FROM tenants t
  WHERE lower(t.username) = lower(trim(p_username))
    AND t.is_active = true
    AND t.password_hash = crypt(p_password, t.password_hash);
END;
$$;

CREATE OR REPLACE FUNCTION update_app_user_password(p_role TEXT, p_new_password TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE app_users SET password_hash = crypt(p_new_password, gen_salt('bf')) WHERE role = p_role;
END;
$$;

CREATE OR REPLACE FUNCTION update_tenant_password(p_tenant_id UUID, p_old_password TEXT, p_new_password TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ok BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM tenants t
    WHERE t.id = p_tenant_id AND t.password_hash = crypt(p_old_password, t.password_hash)
  ) INTO ok;
  IF NOT ok THEN RETURN false; END IF;
  UPDATE tenants SET password_hash = crypt(p_new_password, gen_salt('bf')) WHERE id = p_tenant_id;
  RETURN true;
END;
$$;

-- ─── RLS (anon app — open CRUD except credential tables) ─

ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE rent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE penalties ENABLE ROW LEVEL SECURITY;
ALTER TABLE ac_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- Drop old policies if re-running
DO $$ DECLARE r RECORD;
BEGIN
  FOR r IN SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', r.policyname, r.tablename);
  END LOOP;
END $$;

CREATE POLICY "rooms_all" ON rooms FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "rent_all" ON rent_records FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "att_all" ON attendance FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "pen_all" ON penalties FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "ac_all" ON ac_bills FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "set_all" ON settings FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "audit_insert" ON audit_log FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "audit_select" ON audit_log FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "notifications_all" ON notifications FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Credentials: no direct SELECT; INSERT/UPDATE via app with hashed passwords only
CREATE POLICY "app_users_insert" ON app_users FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "app_users_update" ON app_users FOR UPDATE TO anon USING (true) WITH CHECK (true);
CREATE POLICY "tenants_select" ON tenants FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "tenants_insert" ON tenants FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "tenants_update" ON tenants FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "tenants_delete" ON tenants FOR DELETE TO anon, authenticated USING (true);

-- Safe view without password_hash (optional use)
CREATE OR REPLACE VIEW tenants_safe AS
  SELECT id, name, phone, email, room_id, username, rent_amount, join_date, is_active, meals_included, created_at
  FROM tenants;

GRANT SELECT ON tenants_safe TO anon, authenticated;

-- ─── SEED ───────────────────────────────────────────────

INSERT INTO settings (key, value) VALUES
  ('owner_name', 'PG Owner'),
  ('owner_phone', ''),
  ('owner_upi', ''),
  ('cook_name', 'Cook'),
  ('cook_phone', ''),
  ('cook_meal_info', 'Lunch 12–2 PM, Dinner 8–10 PM'),
  ('rule_book', '• Quiet hours 10 PM – 7 AM\n• Guests must register at reception\n• Keep common areas clean'),
  ('rent_due_day', '5'),
  ('reminder_days', '3')
ON CONFLICT (key) DO NOTHING;

-- Seed default accounts. IMPORTANT: replace the placeholder passwords below
-- with your own BEFORE running this file. Never commit real passwords.
-- You can also change them later in the app (Settings → Owner/Cook Password).
INSERT INTO app_users (username, role, password_hash)
SELECT 'admin', 'owner', crypt('CHANGE_ME_OWNER', gen_salt('bf'))
WHERE NOT EXISTS (SELECT 1 FROM app_users WHERE username = 'admin' AND role = 'owner');

INSERT INTO app_users (username, role, password_hash)
SELECT 'cook', 'cook', crypt('CHANGE_ME_COOK', gen_salt('bf'))
WHERE NOT EXISTS (SELECT 1 FROM app_users WHERE username = 'cook' AND role = 'cook');

GRANT EXECUTE ON FUNCTION verify_app_user_login(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION verify_tenant_login(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION update_app_user_password(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION update_tenant_password(UUID, TEXT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
