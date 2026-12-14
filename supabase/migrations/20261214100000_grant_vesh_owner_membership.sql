-- Apply this BEFORE 20261214120000_close_null_tenant_select.sql.
-- Do not apply it as part of a full db push with the other pending files.
--
-- The confirmed production auth user has no public.tenant_memberships row.
-- get_tenant_id() reads that table, so the RLS change would hide every
-- tenant-scoped row from this user until a membership exists. The role
-- value is owner, which is the admin role allowed by the live check
-- (owner, member). No email or password is stored here.
--
-- Idempotent. Inserts nothing when that auth user or the Vesh tenant is
-- missing. Re-running keeps the role as owner. The migration role bypasses
-- RLS; the "owners can insert memberships" policy cannot create the first
-- owner row.

INSERT INTO public.tenant_memberships (tenant_id, user_id, role)
SELECT
  '00000000-0000-0000-0000-000000000001',
  'd8572b6c-c471-4438-b7d2-95c84561f2bb',
  'owner'
WHERE EXISTS (
  SELECT 1
  FROM auth.users
  WHERE id = 'd8572b6c-c471-4438-b7d2-95c84561f2bb'
)
AND EXISTS (
  SELECT 1
  FROM public.tenants
  WHERE id = '00000000-0000-0000-0000-000000000001'
)
ON CONFLICT (tenant_id, user_id) DO UPDATE
  SET role = 'owner';
