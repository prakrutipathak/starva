-- Run in Supabase SQL Editor (adds notifications + DELETE policies if missing)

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

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_all" ON notifications;
CREATE POLICY "notifications_all" ON notifications FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

-- Ensure DELETE works on all tables (legacy projects may lack these)
DROP POLICY IF EXISTS "rooms_delete" ON rooms;
CREATE POLICY "rooms_delete" ON rooms FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "rent_delete" ON rent_records;
CREATE POLICY "rent_delete" ON rent_records FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "pen_delete" ON penalties;
CREATE POLICY "pen_delete" ON penalties FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "ac_delete" ON ac_bills;
CREATE POLICY "ac_delete" ON ac_bills FOR DELETE TO anon, authenticated USING (true);

NOTIFY pgrst, 'reload schema';
