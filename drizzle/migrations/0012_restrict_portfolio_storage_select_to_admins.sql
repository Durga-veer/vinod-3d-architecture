DROP POLICY IF EXISTS "Anon can view published portfolio images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can view published portfolio images or admin all" ON storage.objects;

CREATE POLICY "Admins can view portfolio images"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'portfolio'
  AND (SELECT public.has_role((SELECT auth.uid()), 'admin'))
);