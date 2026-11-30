REVOKE ALL ON public.ai_requests FROM anon;
REVOKE ALL ON public.ai_requests FROM authenticated;
GRANT SELECT ON public.ai_requests TO authenticated;
GRANT ALL ON public.ai_requests TO service_role;