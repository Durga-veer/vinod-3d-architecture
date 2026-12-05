ALTER TABLE public.enquiry_leads
 ADD COLUMN source text NOT NULL DEFAULT 'form',
 ADD COLUMN email text,
 ADD COLUMN score smallint,
 ADD COLUMN opted_out boolean NOT NULL DEFAULT false,
 ADD COLUMN last_contact_at timestamptz;
UPDATE public.enquiry_leads SET source = CASE WHEN details LIKE '[Estimator]%' THEN 'estimator' WHEN details LIKE '[Assistant]%' THEN 'assistant' ELSE 'form' END;
ALTER TABLE public.enquiry_leads
 ADD CONSTRAINT enquiry_leads_source_check CHECK (source IN ('form','estimator','assistant','whatsapp','instagram','facebook','manual')),
 ADD CONSTRAINT enquiry_leads_email_check CHECK (email IS NULL OR char_length(email) <= 120),
 ADD CONSTRAINT enquiry_leads_score_check CHECK (score IS NULL OR score BETWEEN 0 AND 100);
CREATE INDEX enquiry_leads_status_created_at_idx ON public.enquiry_leads(status, created_at DESC);
ALTER TABLE public.site_settings ADD COLUMN google_review_url text CHECK (google_review_url IS NULL OR char_length(google_review_url) <= 300);

CREATE TABLE public.automation_settings (
 id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
 master_enabled boolean NOT NULL DEFAULT false,
 automations jsonb NOT NULL DEFAULT '{}'::jsonb,
 quiet_start time NOT NULL DEFAULT '21:00',
 quiet_end time NOT NULL DEFAULT '08:00',
 owner_phone text CHECK (owner_phone IS NULL OR char_length(owner_phone) BETWEEN 7 AND 25),
 updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.automation_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.automation_settings TO authenticated;
GRANT ALL ON public.automation_settings TO service_role;
ALTER TABLE public.automation_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can read automation settings" ON public.automation_settings FOR SELECT TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "Admins can update automation settings" ON public.automation_settings FOR UPDATE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
INSERT INTO public.automation_settings(id) VALUES (1);
COMMENT ON COLUMN public.automation_settings.quiet_start IS 'Quiet-hour start in Asia/Kolkata.';
COMMENT ON COLUMN public.automation_settings.quiet_end IS 'Quiet-hour end in Asia/Kolkata.';

CREATE TABLE public.conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel text NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp','instagram','facebook')),
 contact text NOT NULL CHECK (char_length(contact) <= 120),
 contact_name text,
 lead_id uuid REFERENCES public.enquiry_leads(id) ON DELETE SET NULL,
 project_id uuid REFERENCES public.client_projects(id) ON DELETE SET NULL,
 needs_owner boolean NOT NULL DEFAULT false,
 ai_paused boolean NOT NULL DEFAULT false,
 last_inbound_at timestamptz,
 last_outbound_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(channel, contact)
);
REVOKE ALL ON public.conversations FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.conversations TO authenticated;
GRANT ALL ON public.conversations TO service_role;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can read conversations" ON public.conversations FOR SELECT TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "Admins can update conversations" ON public.conversations FOR UPDATE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX conversations_lead_id_idx ON public.conversations(lead_id);
CREATE INDEX conversations_project_id_idx ON public.conversations(project_id);

CREATE TABLE public.inbound_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
 provider_id text UNIQUE,
 kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text','image','audio','document','button','other')),
 body text CHECK (char_length(body) <= 4000),
 media_path text,
 transcript text CHECK (char_length(transcript) <= 8000),
 received_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.inbound_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.inbound_messages TO authenticated;
GRANT ALL ON public.inbound_messages TO service_role;
ALTER TABLE public.inbound_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can read inbound messages" ON public.inbound_messages FOR SELECT TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX inbound_messages_conversation_received_idx ON public.inbound_messages(conversation_id, received_at DESC);

CREATE TABLE public.outbound_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel text NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp','email')),
 automation text NOT NULL CHECK (char_length(automation) BETWEEN 1 AND 60),
 dedupe_key text UNIQUE CHECK (char_length(dedupe_key) <= 200),
 to_phone text,
 to_email text,
 to_name text,
 template text,
 lang text DEFAULT 'en',
 params jsonb NOT NULL DEFAULT '[]'::jsonb,
 body text CHECK (char_length(body) <= 4000),
 media_url text CHECK (char_length(media_url) <= 1000),
 lead_id uuid REFERENCES public.enquiry_leads(id) ON DELETE SET NULL,
 quote_id uuid REFERENCES public.quotes(id) ON DELETE SET NULL,
 project_id uuid REFERENCES public.client_projects(id) ON DELETE SET NULL,
 payment_id uuid REFERENCES public.project_payments(id) ON DELETE SET NULL,
 conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
 status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','delivered','read','failed','simulated','skipped')),
 scheduled_for timestamptz NOT NULL DEFAULT now(),
 sent_at timestamptz,
 provider_id text,
 error text CHECK (char_length(error) <= 1000),
 attempts smallint NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.outbound_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.outbound_messages TO authenticated;
GRANT ALL ON public.outbound_messages TO service_role;
ALTER TABLE public.outbound_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can read outbound messages" ON public.outbound_messages FOR SELECT TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX outbound_messages_status_scheduled_idx ON public.outbound_messages(status, scheduled_for);
CREATE INDEX outbound_messages_lead_id_idx ON public.outbound_messages(lead_id);
CREATE INDEX outbound_messages_quote_id_idx ON public.outbound_messages(quote_id);
CREATE INDEX outbound_messages_project_id_idx ON public.outbound_messages(project_id);
CREATE INDEX outbound_messages_created_at_idx ON public.outbound_messages(created_at DESC);
CREATE INDEX outbound_messages_provider_id_idx ON public.outbound_messages(provider_id);
CREATE INDEX outbound_messages_payment_id_idx ON public.outbound_messages(payment_id);
CREATE INDEX outbound_messages_conversation_id_idx ON public.outbound_messages(conversation_id);

CREATE TABLE public.quote_links (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
 token text UNIQUE NOT NULL CHECK (char_length(token) BETWEEN 32 AND 100),
 preliminary boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz,
 viewed_at timestamptz,
 accepted_at timestamptz
);
REVOKE ALL ON public.quote_links FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.quote_links TO authenticated;
GRANT ALL ON public.quote_links TO service_role;
ALTER TABLE public.quote_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can read quote links" ON public.quote_links FOR SELECT TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX quote_links_quote_id_idx ON public.quote_links(quote_id);

ALTER TABLE public.ai_requests DROP CONSTRAINT ai_requests_feature_check;
ALTER TABLE public.ai_requests ADD CONSTRAINT ai_requests_feature_check CHECK (feature IN ('lead_assist','quote_wording','diary_polish','site_assistant','inbound_reply','lead_score','progress_summary','daily_summary','voice_diary','social_post'));
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;