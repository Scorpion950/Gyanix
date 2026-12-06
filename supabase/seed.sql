-- ============================================================
-- First administrator
-- Gyanix — Run after migrations are applied
-- ============================================================
-- Usage:
--   1. Apply all migrations first.
--   2. Find the intended existing account in Supabase Authentication → Users.
--   3. Copy its Auth user UUID into admin_uuid below.
--   4. Run the edited script in Supabase SQL Editor as the project owner.
-- ============================================================

-- Replace this with the actual UUID from step 2
DO $$
DECLARE
  admin_uuid UUID := '00000000-0000-0000-0000-000000000001'::UUID; -- REPLACE ME
BEGIN
  -- Grant admin role to the first user
  -- The profiles row is already created by the handle_new_user trigger
  INSERT INTO roles (user_id, role, granted_by)
  VALUES (admin_uuid, 'admin', admin_uuid)
  ON CONFLICT (user_id, role) DO NOTHING;

  -- Write to audit log
  INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (
    admin_uuid,
    'role_granted',
    'user',
    admin_uuid::TEXT,
    jsonb_build_object('role', 'admin', 'note', 'Initial seed — first administrator')
  );

  RAISE NOTICE 'Admin role granted to user %', admin_uuid;
END;
$$;
