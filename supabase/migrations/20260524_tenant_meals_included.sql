-- Without-food tenants: no lunch/dinner present-absent tracking
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS meals_included BOOLEAN NOT NULL DEFAULT true;

CREATE OR REPLACE VIEW tenants_safe AS
  SELECT id, name, phone, email, room_id, username, rent_amount, join_date, is_active, meals_included, created_at
  FROM tenants;

NOTIFY pgrst, 'reload schema';
