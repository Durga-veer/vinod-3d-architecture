CREATE TABLE public.site_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  phone text NOT NULL CHECK (char_length(phone) BETWEEN 7 AND 20),
  phone_label text NOT NULL CHECK (char_length(phone_label) BETWEEN 7 AND 25),
  show_ghmc_badge boolean NOT NULL DEFAULT false,
  show_warranty_badge boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.site_settings TO anon;
GRANT SELECT, INSERT, UPDATE ON public.site_settings TO authenticated;
GRANT ALL ON public.site_settings TO service_role;

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view site settings"
ON public.site_settings
FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "Admins can insert site settings"
ON public.site_settings
FOR INSERT
TO authenticated
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can update site settings"
ON public.site_settings
FOR UPDATE
TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

INSERT INTO public.site_settings (id, phone, phone_label)
VALUES (1, '+919849012345', '+91 98490 12345')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE public.rate_cards (
  project_type text PRIMARY KEY CHECK (project_type IN ('Villa', 'Commercial', 'Apartment', 'Renovation')),
  rate_lo integer NOT NULL CHECK (rate_lo BETWEEN 100 AND 100000),
  rate_hi integer NOT NULL CHECK (rate_hi >= rate_lo AND rate_hi <= 100000),
  base_months numeric(4,1) NOT NULL CHECK (base_months BETWEEN 0 AND 60),
  months_per_1000 numeric(4,2) NOT NULL CHECK (months_per_1000 BETWEEN 0 AND 20),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.rate_cards TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rate_cards TO authenticated;
GRANT ALL ON public.rate_cards TO service_role;

ALTER TABLE public.rate_cards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view rate cards"
ON public.rate_cards
FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "Admins can insert rate cards"
ON public.rate_cards
FOR INSERT
TO authenticated
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can update rate cards"
ON public.rate_cards
FOR UPDATE
TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can delete rate cards"
ON public.rate_cards
FOR DELETE
TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

INSERT INTO public.rate_cards (project_type, rate_lo, rate_hi, base_months, months_per_1000)
VALUES
  ('Villa', 2600, 3400, 8.0, 1.30),
  ('Commercial', 2200, 3000, 9.0, 1.10),
  ('Apartment', 2000, 2700, 11.0, 1.40),
  ('Renovation', 1000, 1700, 3.0, 0.70)
ON CONFLICT (project_type) DO NOTHING;

CREATE TABLE public.portfolio_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  category text NOT NULL CHECK (category IN ('Residential', 'Commercial', 'Industrial', 'Government')),
  location text NOT NULL CHECK (char_length(location) <= 120),
  scale text NOT NULL CHECK (char_length(scale) <= 80),
  value_label text NOT NULL CHECK (char_length(value_label) <= 40),
  description text NOT NULL CHECK (char_length(description) <= 600),
  image_path text CHECK (image_path IS NULL OR char_length(image_path) <= 300),
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS portfolio_projects_published_sort_idx
  ON public.portfolio_projects (is_published, sort_order, created_at DESC);

GRANT SELECT ON public.portfolio_projects TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.portfolio_projects TO authenticated;
GRANT ALL ON public.portfolio_projects TO service_role;

ALTER TABLE public.portfolio_projects ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anon can view published portfolio projects"
ON public.portfolio_projects
FOR SELECT
TO anon
USING (is_published = true);

CREATE POLICY "Users can view published portfolio projects and admins can view all"
ON public.portfolio_projects
FOR SELECT
TO authenticated
USING (is_published = true OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can insert portfolio projects"
ON public.portfolio_projects
FOR INSERT
TO authenticated
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can update portfolio projects"
ON public.portfolio_projects
FOR UPDATE
TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can delete portfolio projects"
ON public.portfolio_projects
FOR DELETE
TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Anyone can view portfolio images"
ON storage.objects
FOR SELECT
TO anon, authenticated
USING (bucket_id = 'portfolio');

CREATE POLICY "Admins can upload portfolio images"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'portfolio'
  AND (SELECT public.has_role((SELECT auth.uid()), 'admin'))
);

CREATE POLICY "Admins can update portfolio images"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'portfolio'
  AND (SELECT public.has_role((SELECT auth.uid()), 'admin'))
)
WITH CHECK (
  bucket_id = 'portfolio'
  AND (SELECT public.has_role((SELECT auth.uid()), 'admin'))
);

CREATE POLICY "Admins can delete portfolio images"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'portfolio'
  AND (SELECT public.has_role((SELECT auth.uid()), 'admin'))
);