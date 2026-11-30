DROP POLICY IF EXISTS "Anyone can submit an enquiry lead" ON public.enquiry_leads;

CREATE POLICY "Anyone can submit an enquiry lead"
ON public.enquiry_leads
FOR INSERT
TO anon, authenticated
WITH CHECK (
  length(btrim(name)) BETWEEN 1 AND 100
  AND length(btrim(phone)) BETWEEN 7 AND 25
  AND length(btrim(project_type)) BETWEEN 1 AND 80
  AND (details IS NULL OR length(details) <= 1020)
  AND status = 'new'
);