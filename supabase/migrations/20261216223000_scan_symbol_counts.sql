-- Per-symbol counts for a saved scan, so a multi-plan upload can be
-- queried later without re-reading every detected_items blob.
--
-- Apply this file on its own in the Supabase SQL editor.
-- Do not run `supabase db push` — that would replay the whole history.
--
-- Idempotent. Adds no rows. service_role bypasses RLS, which is how
-- /api/beta writes. Signed-in policies require tenant_id = get_tenant_id().

CREATE TABLE IF NOT EXISTS public.scan_symbol_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  scan_id uuid NOT NULL REFERENCES public.scans(id) ON DELETE CASCADE,
  estimate_ref text,
  drawing_file text,
  symbol_key text NOT NULL,
  symbol_name text NOT NULL,
  category text,
  legend_id uuid REFERENCES public.legend_library(id) ON DELETE SET NULL,
  detected_count integer NOT NULL DEFAULT 0,
  confirmed_count integer,
  status text NOT NULL DEFAULT 'detected',
  confidence numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scan_symbol_counts_status_check CHECK (status IN ('detected', 'confirmed', 'rejected')),
  CONSTRAINT scan_symbol_counts_scan_id_symbol_key_key UNIQUE (scan_id, symbol_key)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'scan_symbol_counts_scan_id_symbol_key_key'
      AND conrelid = 'public.scan_symbol_counts'::regclass
  ) THEN
    ALTER TABLE public.scan_symbol_counts
      ADD CONSTRAINT scan_symbol_counts_scan_id_symbol_key_key UNIQUE (scan_id, symbol_key);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'scan_symbol_counts_status_check'
      AND conrelid = 'public.scan_symbol_counts'::regclass
  ) THEN
    ALTER TABLE public.scan_symbol_counts
      ADD CONSTRAINT scan_symbol_counts_status_check
      CHECK (status IN ('detected', 'confirmed', 'rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS scan_symbol_counts_tenant_symbol_idx
  ON public.scan_symbol_counts (tenant_id, symbol_key);

CREATE INDEX IF NOT EXISTS scan_symbol_counts_tenant_scan_idx
  ON public.scan_symbol_counts (tenant_id, scan_id);

CREATE INDEX IF NOT EXISTS scan_symbol_counts_tenant_estimate_idx
  ON public.scan_symbol_counts (tenant_id, estimate_ref);

COMMENT ON TABLE public.scan_symbol_counts IS
  'One row per symbol per scan. symbol_key is a lowercase slug so the same symbol groups across plans. Counts are quantities, not prices.';

COMMENT ON COLUMN public.scan_symbol_counts.symbol_key IS
  'Lowercase slug of the symbol, used to group the same mark across plans.';

COMMENT ON COLUMN public.scan_symbol_counts.detected_count IS
  'Live quantity. Rejected marks are not included.';

COMMENT ON COLUMN public.scan_symbol_counts.confirmed_count IS
  'Quantity a person confirmed or added. Null until someone reviews the symbol.';

CREATE OR REPLACE FUNCTION public.scan_symbol_counts_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS scan_symbol_counts_set_updated_at ON public.scan_symbol_counts;
CREATE TRIGGER scan_symbol_counts_set_updated_at
  BEFORE UPDATE ON public.scan_symbol_counts
  FOR EACH ROW
  EXECUTE FUNCTION public.scan_symbol_counts_touch_updated_at();

ALTER TABLE public.scan_symbol_counts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members read scan symbol counts" ON public.scan_symbol_counts;
CREATE POLICY "Members read scan symbol counts"
  ON public.scan_symbol_counts
  FOR SELECT
  TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Members insert scan symbol counts" ON public.scan_symbol_counts;
CREATE POLICY "Members insert scan symbol counts"
  ON public.scan_symbol_counts
  FOR INSERT
  TO authenticated
  WITH CHECK (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Members update scan symbol counts" ON public.scan_symbol_counts;
CREATE POLICY "Members update scan symbol counts"
  ON public.scan_symbol_counts
  FOR UPDATE
  TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id())
  WITH CHECK (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

DROP POLICY IF EXISTS "Members delete scan symbol counts" ON public.scan_symbol_counts;
CREATE POLICY "Members delete scan symbol counts"
  ON public.scan_symbol_counts
  FOR DELETE
  TO authenticated
  USING (tenant_id IS NOT NULL AND tenant_id = public.get_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.scan_symbol_counts TO authenticated, service_role;
