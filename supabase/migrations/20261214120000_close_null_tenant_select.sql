-- Close the tenant_id IS NULL read hatch on financial tables.
--
-- Apply 20261214100000_grant_vesh_owner_membership.sql first. The confirmed
-- auth user has no membership row, and get_tenant_id() is null without one,
-- so this file alone would leave that user unable to read tenant-scoped
-- rows through a signed-in Supabase client.
--
-- Live policies on estimates, scans, rate_library, timesheets, variations,
-- and variation_reports still allow
--   tenant_id = get_tenant_id() OR tenant_id IS NULL
-- for the authenticated role. materials_requests and workspace_settings
-- use the same OR on read and write. A signed-in user with no membership
-- (get_tenant_id() is null) can therefore read every row whose tenant_id
-- is null. Anon is not a policy role, so the anon key already receives no
-- rows from these tables. This file does not change that.
--
-- 20260507130000_close_tenant_rls_hatch.sql is in the repo and is not in
-- the live migration history. This migration repeats only the hatch close,
-- idempotently, and does not apply the rest of the unapplied history.
--
-- Null tenant_id values are stamped to Vesh Electrical before the policies
-- change, which is how /api/beta already treats those rows. Rows that
-- already have a tenant_id are left as they are. Nothing is deleted.
--
-- service_role has BYPASSRLS. /api/beta/* and /api/supplier/:token keep
-- using that key, so this does not change those handlers. A signed-in
-- Supabase client (AUTH_DISABLED=false) will stop seeing null-tenant rows
-- that were not stamped. There is no membership row in production today,
-- so JWT reads already miss tenant-scoped rows until a membership exists.

UPDATE public.estimates SET tenant_id = '00000000-0000-0000-0000-000000000001' WHERE tenant_id IS NULL;
UPDATE public.scans SET tenant_id = '00000000-0000-0000-0000-000000000001' WHERE tenant_id IS NULL;
UPDATE public.rate_library SET tenant_id = '00000000-0000-0000-0000-000000000001' WHERE tenant_id IS NULL;
UPDATE public.timesheets SET tenant_id = '00000000-0000-0000-0000-000000000001' WHERE tenant_id IS NULL;
UPDATE public.variations SET tenant_id = '00000000-0000-0000-0000-000000000001' WHERE tenant_id IS NULL;
UPDATE public.variation_reports SET tenant_id = '00000000-0000-0000-0000-000000000001' WHERE tenant_id IS NULL;
UPDATE public.materials_requests SET tenant_id = '00000000-0000-0000-0000-000000000001' WHERE tenant_id IS NULL;
UPDATE public.workspace_settings SET tenant_id = '00000000-0000-0000-0000-000000000001' WHERE tenant_id IS NULL;

DROP POLICY IF EXISTS "Tenant members can select own tenant estimates" ON public.estimates;
CREATE POLICY "Tenant members can select own tenant estimates"
  ON public.estimates FOR SELECT TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Tenant members can select own tenant scans" ON public.scans;
CREATE POLICY "Tenant members can select own tenant scans"
  ON public.scans FOR SELECT TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Tenant members can select own tenant rate_library" ON public.rate_library;
CREATE POLICY "Tenant members can select own tenant rate_library"
  ON public.rate_library FOR SELECT TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Tenant members can select own tenant timesheets" ON public.timesheets;
CREATE POLICY "Tenant members can select own tenant timesheets"
  ON public.timesheets FOR SELECT TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Tenant members can select own tenant variations" ON public.variations;
CREATE POLICY "Tenant members can select own tenant variations"
  ON public.variations FOR SELECT TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Tenant members can select own tenant variation_reports" ON public.variation_reports;
CREATE POLICY "Tenant members can select own tenant variation_reports"
  ON public.variation_reports FOR SELECT TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Members read materials requests" ON public.materials_requests;
CREATE POLICY "Members read materials requests"
  ON public.materials_requests FOR SELECT TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Members write materials requests" ON public.materials_requests;
CREATE POLICY "Members write materials requests"
  ON public.materials_requests FOR ALL TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id())
  WITH CHECK (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Members read workspace settings" ON public.workspace_settings;
CREATE POLICY "Members read workspace settings"
  ON public.workspace_settings FOR SELECT TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Members write workspace settings" ON public.workspace_settings;
CREATE POLICY "Members write workspace settings"
  ON public.workspace_settings FOR ALL TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id())
  WITH CHECK (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());
