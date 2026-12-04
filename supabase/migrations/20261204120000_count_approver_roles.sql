-- Directors and office admins can approve measured symbol counts.
-- Owners already can. Site staff stay on the member role.

ALTER TABLE tenant_memberships DROP CONSTRAINT IF EXISTS tenant_memberships_role_check;

ALTER TABLE tenant_memberships
  ADD CONSTRAINT tenant_memberships_role_check
  CHECK (role IN ('owner', 'member', 'director', 'office_admin'));

COMMENT ON TABLE tenant_memberships IS
  'Links auth.users to tenants. owner, director, and office_admin can approve measured symbol counts. member is a site or standard collaborator.';
