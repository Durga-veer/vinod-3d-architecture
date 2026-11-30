CREATE SEQUENCE public.quote_number_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE public.quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_number TEXT UNIQUE NOT NULL,
  lead_id UUID REFERENCES public.enquiry_leads(id) ON DELETE SET NULL,
  client_name TEXT NOT NULL CHECK (char_length(client_name) BETWEEN 1 AND 100),
  client_phone TEXT NOT NULL CHECK (char_length(client_phone) BETWEEN 7 AND 25),
  client_email TEXT CHECK (client_email IS NULL OR char_length(client_email) <= 120),
  site_location TEXT CHECK (site_location IS NULL OR char_length(site_location) <= 200),
  project_type TEXT NOT NULL CHECK (char_length(project_type) BETWEEN 1 AND 80),
  built_up_area INTEGER CHECK (built_up_area IS NULL OR built_up_area BETWEEN 1 AND 1000000),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'rejected', 'expired')),
  gst_percent NUMERIC(5, 2) NOT NULL DEFAULT 18 CHECK (gst_percent BETWEEN 0 AND 28),
  discount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  terms TEXT CHECK (terms IS NULL OR char_length(terms) <= 4000),
  valid_until DATE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.quotes TO authenticated;
GRANT ALL ON public.quotes TO service_role;

ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view quotes"
  ON public.quotes FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can insert quotes"
  ON public.quotes FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can update quotes"
  ON public.quotes FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can delete quotes"
  ON public.quotes FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE INDEX quotes_created_at_idx ON public.quotes (created_at DESC);
CREATE INDEX quotes_lead_id_idx ON public.quotes (lead_id);
CREATE INDEX quotes_created_by_idx ON public.quotes (created_by);

CREATE TABLE public.quote_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id UUID NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL CHECK (char_length(description) BETWEEN 1 AND 300),
  unit TEXT NOT NULL CHECK (char_length(unit) BETWEEN 1 AND 20),
  quantity NUMERIC(14, 2) NOT NULL CHECK (quantity > 0),
  rate NUMERIC(14, 2) NOT NULL CHECK (rate >= 0)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.quote_items TO authenticated;
GRANT ALL ON public.quote_items TO service_role;

ALTER TABLE public.quote_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view quote items"
  ON public.quote_items FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can insert quote items"
  ON public.quote_items FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can update quote items"
  ON public.quote_items FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can delete quote items"
  ON public.quote_items FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE INDEX quote_items_quote_id_sort_order_idx ON public.quote_items (quote_id, sort_order);

CREATE OR REPLACE FUNCTION public.set_quote_number()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.quote_number := 'VC-' || to_char(now() AT TIME ZONE 'UTC', 'YYYY') || '-' || lpad(nextval('public.quote_number_seq')::text, 4, '0');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_quote_number() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_quotes_set_quote_number
  BEFORE INSERT ON public.quotes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_quote_number();

CREATE OR REPLACE FUNCTION public.set_quotes_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_quotes_updated_at
  BEFORE UPDATE ON public.quotes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_quotes_updated_at();