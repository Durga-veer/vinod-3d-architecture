-- Speed indexes: one for each column the app searches or sorts by that had none yet.
-- Safe to run more than once. Already part of supabase-setup.sql for new projects.
-- For the live project: Supabase dashboard > SQL Editor > New query > paste this file > Run.

-- Admin "Client Projects" list and the WhatsApp number lookup, newest first
CREATE INDEX IF NOT EXISTS client_projects_created_at_idx
  ON public.client_projects (created_at DESC);

-- Admin client picker, newest sign-ups first
CREATE INDEX IF NOT EXISTS profiles_created_at_idx
  ON public.profiles (created_at DESC);

-- WhatsApp inbox, most recent message first
CREATE INDEX IF NOT EXISTS conversations_last_inbound_at_idx
  ON public.conversations (last_inbound_at DESC NULLS LAST);

-- "Chats waiting for you" count in the morning summary (only the few flagged rows)
CREATE INDEX IF NOT EXISTS conversations_needs_owner_idx
  ON public.conversations (id) WHERE needs_owner;

-- One chat thread: the messages sent to it, newest first
CREATE INDEX IF NOT EXISTS outbound_messages_conversation_created_idx
  ON public.outbound_messages (conversation_id, created_at DESC);

-- "Quotes viewed in the last day" in the morning summary
CREATE INDEX IF NOT EXISTS quote_links_viewed_at_idx
  ON public.quote_links (viewed_at DESC) WHERE viewed_at IS NOT NULL;

-- Quotes waiting on the client (status = 'sent'): follow-ups and reminders
CREATE INDEX IF NOT EXISTS quotes_status_created_at_idx
  ON public.quotes (status, created_at DESC);

-- Site-diary review and social-post candidates: recent updates across all projects
CREATE INDEX IF NOT EXISTS project_updates_created_at_idx
  ON public.project_updates (created_at DESC);
