DROP POLICY IF EXISTS "Anyone can submit an enquiry lead" ON public.enquiry_leads;
REVOKE INSERT ON public.enquiry_leads FROM anon, authenticated;

ALTER TABLE public.enquiry_leads
  ADD CONSTRAINT enquiry_leads_name_length_check CHECK (char_length(name) BETWEEN 1 AND 100),
  ADD CONSTRAINT enquiry_leads_phone_length_check CHECK (char_length(phone) BETWEEN 7 AND 25),
  ADD CONSTRAINT enquiry_leads_project_type_length_check CHECK (char_length(project_type) BETWEEN 1 AND 80),
  ADD CONSTRAINT enquiry_leads_details_length_check CHECK (details IS NULL OR char_length(details) <= 1100),
  ADD CONSTRAINT enquiry_leads_status_check CHECK (status IN ('new', 'contacted', 'quoted', 'closed'));

CREATE INDEX IF NOT EXISTS enquiry_leads_phone_created_at_idx
  ON public.enquiry_leads (phone, created_at);

CREATE OR REPLACE FUNCTION public.enforce_enquiry_lead_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recent_count integer;
BEGIN
  SELECT count(*)
    INTO recent_count
    FROM public.enquiry_leads
   WHERE phone = NEW.phone
     AND created_at >= now() - interval '10 minutes';

  IF recent_count >= 3 THEN
    RAISE EXCEPTION 'Too many enquiry submissions for this phone number. Please try again later.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_enquiry_lead_rate_limit() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_enquiry_lead_rate_limit() TO service_role;

DROP TRIGGER IF EXISTS enquiry_leads_rate_limit_trigger ON public.enquiry_leads;
CREATE TRIGGER enquiry_leads_rate_limit_trigger
  BEFORE INSERT ON public.enquiry_leads
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_enquiry_lead_rate_limit();

ALTER TABLE public.client_projects
  ALTER COLUMN stage SET DEFAULT 'Site marking',
  ADD CONSTRAINT client_projects_stage_check CHECK (
    stage IN ('Site marking', 'Foundation', 'Brickwork', 'Structure', 'Finishing', 'Landscaping', 'Handover')
  );