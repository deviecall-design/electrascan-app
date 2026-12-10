-- A returned quote is not ready_for_approval.
-- estimates.status stays inside draft/sent/viewed/approved.
-- approval_status gains 'returned' so Vesh can tell a return from a draft.
-- Not applied in this change. Run with `npx supabase db push` when ready.

ALTER TABLE public.estimates
  DROP CONSTRAINT IF EXISTS estimates_approval_status_check;

ALTER TABLE public.estimates
  ADD CONSTRAINT estimates_approval_status_check
  CHECK (
    approval_status IS NULL
    OR approval_status IN (
      'ready_for_approval',
      'sent_for_signature',
      'approved',
      'materials_sent',
      'returned'
    )
  );
