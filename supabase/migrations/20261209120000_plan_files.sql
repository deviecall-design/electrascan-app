-- Private plan files for symbol search on a reopened scan.
--
-- The upload session used to keep the PDF in browser memory only.
-- This stores it at {tenant_id}/{scan_id}.pdf in the plan-files bucket.
-- Apply this migration before saved scans can reload the plan.
-- Until it is applied, the app keeps the file for the current visit
-- and asks for a re-upload on the next visit. It does not error.
--
-- Do not make the bucket public. Authenticated members only see their
-- own tenant folder. The beta API uses the service role and writes the
-- Vesh tenant id itself.

ALTER TABLE public.scans ADD COLUMN IF NOT EXISTS plan_storage_path text;

COMMENT ON COLUMN public.scans.plan_storage_path IS
  'Object path in the private plan-files bucket: {tenant_id}/{scan_id}.pdf or .png. Null until the plan is stored.';

INSERT INTO storage.buckets (id, name, public)
VALUES ('plan-files', 'plan-files', false)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'storage' AND table_name = 'buckets' AND column_name = 'file_size_limit'
  ) THEN
    UPDATE storage.buckets
    SET file_size_limit = 52428800
    WHERE id = 'plan-files';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'storage' AND table_name = 'buckets' AND column_name = 'allowed_mime_types'
  ) THEN
    UPDATE storage.buckets
    SET allowed_mime_types = ARRAY['application/pdf', 'image/png']
    WHERE id = 'plan-files';
  END IF;
END $$;

DROP POLICY IF EXISTS "Tenant members read plan files" ON storage.objects;
CREATE POLICY "Tenant members read plan files"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'plan-files'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "Tenant members upload plan files" ON storage.objects;
CREATE POLICY "Tenant members upload plan files"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'plan-files'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "Tenant members replace plan files" ON storage.objects;
CREATE POLICY "Tenant members replace plan files"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'plan-files'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  )
  WITH CHECK (
    bucket_id = 'plan-files'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "Tenant members delete plan files" ON storage.objects;
CREATE POLICY "Tenant members delete plan files"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'plan-files'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );
