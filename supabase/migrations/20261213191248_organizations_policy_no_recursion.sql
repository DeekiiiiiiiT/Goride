-- Fix: "infinite recursion detected in policy for relation organizations".
--
-- The SELECT policy "Creators can view their external organizations" read
-- public.organizations inside its own USING clause, so every direct read of
-- organizations by a signed-in non-staff user failed with a 500.
--
-- The ownership check now goes through a SECURITY DEFINER helper, which reads
-- organizations without running its policies again. Same rule as before: a
-- user sees an external organization when they own the organization that
-- created it.

CREATE OR REPLACE FUNCTION public.user_owns_org(org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organizations o
    WHERE o.id = org
      AND o.owner_id = auth.uid()
  );
$$;

ALTER FUNCTION public.user_owns_org(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.user_owns_org(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_owns_org(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Creators can view their external organizations" ON public.organizations;

CREATE POLICY "Creators can view their external organizations"
  ON public.organizations
  FOR SELECT
  TO authenticated
  USING (
    is_external = true
    AND created_by_org_id IS NOT NULL
    AND public.user_owns_org(created_by_org_id)
  );
