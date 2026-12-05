# Phase 1 schema request for Lovable

Paste everything below the line into Lovable chat. It only changes the database (and schedules one cron job); the app code is written separately.

---

Please make these database changes for the new WhatsApp automation (Phase 1). Follow the existing conventions: RLS on every table, admin checks via `(SELECT public.has_role((SELECT auth.uid()), 'admin'))`, `GRANT ALL ... TO service_role`, timestamps as `timestamptz default now()`. Do not change any app code.

## 1. `enquiry_leads`: new columns
- `source text not null default 'form'` with CHECK in ('form','estimator','assistant','whatsapp','instagram','facebook','manual'). Backfill: rows whose `details` start with `[Estimator]` → 'estimator', `[Assistant]` → 'assistant'.
- `email text` (CHECK null or length ≤ 120)
- `score smallint` (CHECK null or 0–100)
- `opted_out boolean not null default false`
- `last_contact_at timestamptz`
- index on `(status, created_at desc)`

## 2. `site_settings`: new column
- `google_review_url text` (CHECK null or length ≤ 300)

## 3. New table `automation_settings` (singleton, like `site_settings`)
- `id smallint primary key default 1 check (id = 1)`
- `master_enabled boolean not null default false`
- `automations jsonb not null default '{}'::jsonb` (per-automation switches, e.g. `{"lead_welcome": {"enabled": true}}`)
- `quiet_start time not null default '21:00'`, `quiet_end time not null default '08:00'` (Asia/Kolkata)
- `owner_phone text` (CHECK null or length 7–25)
- `updated_at timestamptz not null default now()`
- insert the single row id=1.
- RLS: admins select/update; service_role all; nobody else.

## 4. New table `outbound_messages` (outbox / message log)
- `id uuid pk default gen_random_uuid()`
- `channel text not null default 'whatsapp'` CHECK in ('whatsapp','email')
- `automation text not null` (length 1–60)
- `dedupe_key text unique` (length ≤ 200)
- `to_phone text`, `to_email text`, `to_name text`
- `template text` (Meta template name, null for free text), `lang text default 'en'`
- `params jsonb not null default '[]'::jsonb`, `body text` (≤ 4000), `media_url text` (≤ 1000)
- `lead_id uuid references enquiry_leads(id) on delete set null`
- `quote_id uuid references quotes(id) on delete set null`
- `project_id uuid references client_projects(id) on delete set null`
- `payment_id uuid references project_payments(id) on delete set null`
- `conversation_id uuid references conversations(id) on delete set null`
- `status text not null default 'queued'` CHECK in ('queued','sending','sent','delivered','read','failed','simulated','skipped')
- `scheduled_for timestamptz not null default now()`, `sent_at timestamptz`, `provider_id text`, `error text` (≤ 1000), `attempts smallint not null default 0`
- `created_at timestamptz not null default now()`
- indexes: `(status, scheduled_for)`, `(lead_id)`, `(quote_id)`, `(project_id)`, `(created_at desc)`, `(provider_id)`
- RLS: admins SELECT only; writes only by service_role (no insert/update/delete policies for authenticated).

## 5. New tables `conversations` and `inbound_messages`
`conversations`:
- `id uuid pk`, `channel text not null default 'whatsapp'` CHECK in ('whatsapp','instagram','facebook')
- `contact text not null` (phone digits or social handle, ≤ 120), unique `(channel, contact)`
- `contact_name text`, `lead_id uuid references enquiry_leads(id) on delete set null`, `project_id uuid references client_projects(id) on delete set null`
- `needs_owner boolean not null default false`, `ai_paused boolean not null default false`
- `last_inbound_at timestamptz`, `last_outbound_at timestamptz`, `created_at timestamptz not null default now()`
- RLS: admins SELECT and UPDATE; service_role all.

`inbound_messages`:
- `id uuid pk`, `conversation_id uuid not null references conversations(id) on delete cascade`
- `provider_id text unique`, `kind text not null default 'text'` CHECK in ('text','image','audio','document','button','other')
- `body text` (≤ 4000), `media_path text`, `transcript text` (≤ 8000)
- `received_at timestamptz not null default now()`
- index `(conversation_id, received_at desc)`
- RLS: admins SELECT only; service_role all.

## 6. New table `quote_links` (public link to view/accept a quote)
- `id uuid pk`, `quote_id uuid not null references quotes(id) on delete cascade`
- `token text unique not null` (length 32–100)
- `preliminary boolean not null default false`
- `created_at timestamptz not null default now()`, `expires_at timestamptz`, `viewed_at timestamptz`, `accepted_at timestamptz`
- index `(quote_id)`
- RLS: admins SELECT only; service_role all. (The public page reads it through the server with the service role, never directly.)

## 7. Extend `ai_requests.feature` CHECK
Add: 'inbound_reply', 'lead_score', 'progress_summary', 'daily_summary', 'voice_diary', 'social_post' (keep the existing four).

## 8. Scheduled job
Enable `pg_net`. Schedule a `pg_cron` job named `automation-tick` every 10 minutes that POSTs to `https://<published site>/api/cron/tick` with header `Authorization: Bearer <LOVABLE_CRON_SECRET>` (the standard Lovable cron setup, secret from vault), empty JSON body.

## 9. Secrets (names only; values will be added later by the owner)
Please add these as empty/placeholder secrets so they can be filled in later: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `PUBLIC_SITE_URL`.
