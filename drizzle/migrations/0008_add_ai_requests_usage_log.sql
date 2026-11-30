CREATE TABLE public.ai_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  client_key text NULL CHECK (char_length(client_key) <= 64),
  feature text NOT NULL CHECK (feature IN ('lead_assist', 'quote_wording', 'diary_polish', 'site_assistant')),
  ok boolean NOT NULL DEFAULT true,
  input_chars integer NOT NULL DEFAULT 0,
  output_chars integer NOT NULL DEFAULT 0
);

GRANT SELECT ON public.ai_requests TO authenticated;
GRANT ALL ON public.ai_requests TO service_role;

ALTER TABLE public.ai_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read AI usage"
ON public.ai_requests
FOR SELECT
TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin')));

CREATE INDEX ai_requests_feature_created_at_idx
ON public.ai_requests (feature, created_at DESC);

CREATE INDEX ai_requests_client_key_created_at_idx
ON public.ai_requests (client_key, created_at DESC);

CREATE INDEX ai_requests_user_id_created_at_idx
ON public.ai_requests (user_id, created_at DESC);