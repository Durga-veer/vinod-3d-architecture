DROP POLICY IF EXISTS "Anyone can view site settings" ON public.site_settings;

CREATE POLICY "Anyone can view site settings"
ON public.site_settings
FOR SELECT
TO anon, authenticated
USING (id = 1);

DROP POLICY IF EXISTS "Anyone can view portfolio images" ON storage.objects;

CREATE POLICY "Anon can view published portfolio images"
ON storage.objects
FOR SELECT
TO anon
USING (
  bucket_id = 'portfolio'
  AND EXISTS (
    SELECT 1
    FROM public.portfolio_projects p
    WHERE p.is_published = true
      AND p.image_path = name
  )
);

CREATE POLICY "Authenticated can view published portfolio images or admin all"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'portfolio'
  AND (
    EXISTS (
      SELECT 1
      FROM public.portfolio_projects p
      WHERE p.is_published = true
        AND p.image_path = name
    )
    OR (SELECT public.has_role((SELECT auth.uid()), 'admin'))
  )
);