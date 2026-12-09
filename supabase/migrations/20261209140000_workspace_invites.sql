-- Minimal invite list for a workspace.
--
-- Apply after 20261204120000_count_approver_roles.sql so a director or
-- office admin invite can become a membership.
--
-- This does not change get_tenant_id(), and it does not move anyone who
-- already has a membership. An email on this list joins that tenant the
-- next time they sign in, with the role on the row.

CREATE TABLE IF NOT EXISTS public.tenant_invites (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email      text NOT NULL,
  tenant_id  uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'member',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_invites_email_key UNIQUE (email)
);

ALTER TABLE public.tenant_invites DROP CONSTRAINT IF EXISTS tenant_invites_role_check;
ALTER TABLE public.tenant_invites
  ADD CONSTRAINT tenant_invites_role_check
  CHECK (role IN ('owner', 'member', 'director', 'office_admin'));

CREATE OR REPLACE FUNCTION public.tenant_invites_normalize()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.email := lower(btrim(NEW.email));
  IF NEW.role IS NULL OR NEW.role NOT IN ('owner', 'member', 'director', 'office_admin') THEN
    NEW.role := 'member';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tenant_invites_normalize ON public.tenant_invites;
CREATE TRIGGER tenant_invites_normalize
  BEFORE INSERT OR UPDATE ON public.tenant_invites
  FOR EACH ROW
  EXECUTE FUNCTION public.tenant_invites_normalize();

ALTER TABLE public.tenant_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_invites FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage tenant invites" ON public.tenant_invites;
CREATE POLICY "Owners manage tenant invites"
  ON public.tenant_invites
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_memberships AS m
      WHERE m.tenant_id = tenant_invites.tenant_id
        AND m.user_id = (SELECT auth.uid())
        AND m.role = 'owner'
    )
  )
  WITH CHECK (
    role IN ('owner', 'member', 'director', 'office_admin')
    AND tenant_id = public.get_tenant_id()
    AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS m
      WHERE m.tenant_id = tenant_invites.tenant_id
        AND m.user_id = (SELECT auth.uid())
        AND m.role = 'owner'
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tenant_invites TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_workspace_invite()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  user_email text;
  invited_tenant uuid;
  invited_role text;
  existing uuid;
BEGIN
  IF uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT tenant_id INTO existing
  FROM public.tenant_memberships
  WHERE user_id = uid
  ORDER BY created_at ASC
  LIMIT 1;

  IF existing IS NOT NULL THEN
    RETURN existing;
  END IF;

  SELECT lower(btrim(email)) INTO user_email
  FROM auth.users
  WHERE id = uid;

  IF user_email IS NULL OR user_email = '' THEN
    RETURN NULL;
  END IF;

  SELECT tenant_id, role INTO invited_tenant, invited_role
  FROM public.tenant_invites
  WHERE email = user_email
  LIMIT 1;

  IF invited_tenant IS NULL THEN
    RETURN NULL;
  END IF;

  IF invited_role NOT IN ('owner', 'member', 'director', 'office_admin') THEN
    invited_role := 'member';
  END IF;

  INSERT INTO public.tenant_memberships (tenant_id, user_id, role)
  VALUES (invited_tenant, uid, invited_role)
  ON CONFLICT (tenant_id, user_id) DO NOTHING;

  RETURN invited_tenant;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_workspace_invite() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_workspace_invite() TO authenticated;

COMMENT ON FUNCTION public.claim_workspace_invite() IS
  'If the signed-in email is invited and has no membership yet, join that tenant with the invited role. Never creates a tenant and never moves an existing membership.';
