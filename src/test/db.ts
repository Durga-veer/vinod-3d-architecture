import { PGlite, type Transaction } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Stand-ins for the Supabase parts migrations expect. Cron jobs never run, requests are never sent.
const SUPABASE_SHIM = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role supabase_admin nologin;
create role supabase_auth_admin nologin;
create schema extensions;
create extension pgcrypto with schema extensions;
create extension "uuid-ossp" with schema extensions;
set search_path = "$user", public, extensions;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz,
  raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', created_at timestamptz default now());
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
create schema storage;
create table storage.buckets (id text primary key, name text, owner uuid, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets,
  name text, owner uuid, metadata jsonb, created_at timestamptz default now());
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
create schema cron;
create table cron.job (jobid bigserial primary key, jobname text, schedule text, command text,
  database text, username text, active boolean);
create table cron.job_run_details (jobid bigint, runid bigint, job_pid int, database text, username text,
  command text, status text, return_message text, start_time timestamptz, end_time timestamptz);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ select 0::bigint $$;
create function cron.unschedule(job_name text) returns boolean language sql as $$ select true $$;
create function cron.unschedule(job_id bigint) returns boolean language sql as $$ select true $$;
create function cron.alter_job(job_id bigint, schedule text default null, command text default null,
  database text default null, username text default null, active boolean default null) returns void language sql as $$ $$;
create schema net;
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
  timeout_milliseconds int default 5000) returns bigint language sql as $$ select 0::bigint $$;
create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text, description text, secret text);
create view vault.decrypted_secrets as select *, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '')
  returns uuid language sql as $$ select gen_random_uuid() $$;
grant usage on schema public, auth, storage, extensions, cron, vault to anon, authenticated, service_role;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
create publication supabase_realtime with (publish_generated_columns = stored);
`;

// PGlite has no build of these; the shim stands in for what migrations call.
const PLATFORM_EXTENSIONS =
  /create\s+extension\s+(if\s+not\s+exists\s+)?"?(pg_cron|pg_net|pg_graphql|pgjwt|pgsodium|supabase_vault)"?[^;]*;/gi;

// Returns a fresh database with every migration applied: supabase/migrations, then drizzle/migrations, each in file name order.
export async function testDb() {
  const dirs = ["supabase/migrations", "drizzle/migrations"].filter((d) =>
    existsSync(join(process.cwd(), d)),
  );
  if (dirs.length === 0) throw new Error("No supabase/migrations or drizzle/migrations folder");
  const db = new PGlite({ extensions: { btree_gist, citext, pgcrypto, uuid_ossp, vector } });
  // The live project's default grants, as the skill's default-grants query printed them.
  const grants = join(process.cwd(), "src/test/default-grants.sql");
  await db.exec(SUPABASE_SHIM + (existsSync(grants) ? readFileSync(grants, "utf8") : ""));
  for (const dir of dirs) {
    for (const file of readdirSync(join(process.cwd(), dir))
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      try {
        await db.exec(
          readFileSync(join(process.cwd(), dir, file), "utf8").replace(PLATFORM_EXTENSIONS, ""),
        );
      } catch (error) {
        throw new Error(`Migration ${dir}/${file} failed: ${(error as Error).message}`);
      }
    }
  }
  return db;
}

/** A fresh database with only the Supabase stand-ins: no migrations and no default grants. */
export async function emptySupabaseDb() {
  const db = new PGlite({ extensions: { btree_gist, citext, pgcrypto, uuid_ossp, vector } });
  await db.exec(SUPABASE_SHIM);
  return db;
}

/** PGlite can't load these platform extensions; the shim stands in for them. */
export const stripPlatformExtensions = (sql: string) => sql.replace(PLATFORM_EXTENSIONS, "");

export async function createUser(db: PGlite, email: string) {
  const { rows } = await db.query<{ id: string }>(
    "insert into auth.users (email) values ($1) returning id",
    [email],
  );
  const [user] = rows;
  if (!user) throw new Error(`Inserting ${email} into auth.users returned no row`);
  return user.id;
}

// Runs fn with row-level security applied, as the signed-in user, or as a signed-out visitor when userId is null.
export function asUser<T>(db: PGlite, userId: string | null, fn: (tx: Transaction) => Promise<T>) {
  return db.transaction(async (tx) => {
    const role = userId ? "authenticated" : "anon";
    // Claims shaped like a Supabase access token, so policies reading auth.jwt() see what production sends.
    await tx.query(
      `select set_config('request.jwt.claims', coalesce((select jsonb_build_object('sub', id, 'role', 'authenticated',
         'aud', 'authenticated', 'email', email, 'is_anonymous', false, 'app_metadata', raw_app_meta_data,
         'user_metadata', raw_user_meta_data) from auth.users where id = $1::uuid), '{"role": "anon"}')::text, true)`,
      [userId],
    );
    await tx.exec(`set local role ${role}`);
    return fn(tx);
  });
}
