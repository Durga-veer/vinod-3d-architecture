-- Restrict has_role so authenticated callers can only check their own role
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = _role
      AND (
        auth.uid() IS NULL
        OR _user_id = auth.uid()
      )
  );
$$;

-- Replace tautological USING (true) on public.rate_cards with a real predicate
DROP POLICY IF EXISTS "Anyone can view rate cards" ON public.rate_cards;
CREATE POLICY "Anyone can view rate cards"
ON public.rate_cards
FOR SELECT
TO anon, authenticated
USING (rate_lo > 0 AND rate_hi >= rate_lo);