// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createUser, emptySupabaseDb, stripPlatformExtensions, testDb } from "@/test/db";

const SETUP = join(process.cwd(), "docs/free-hosting/supabase-setup.sql");
const SPEED = join(process.cwd(), "docs/free-hosting/speed-indexes.sql");

describe("free Supabase setup script", () => {
  it("is up to date with the migrations", () => {
    const before = readFileSync(SETUP, "utf8");
    execFileSync(process.execPath, ["tools/build-supabase-setup.mjs"], { stdio: "ignore" });
    expect(readFileSync(SETUP, "utf8")).toBe(before);
  });

  it("builds the whole database in one run, with storage and a first admin", async () => {
    const db = await emptySupabaseDb();
    await db.exec(stripPlatformExtensions(readFileSync(SETUP, "utf8")));

    const tables = await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public'",
    );
    const names = tables.rows.map((r) => r.table_name);
    for (const t of [
      "enquiry_leads",
      "quotes",
      "client_projects",
      "project_updates",
      "outbound_messages",
      "conversations",
      "automation_settings",
      "site_settings",
    ])
      expect(names).toContain(t);

    const buckets = await db.query<{ id: string; public: boolean }>(
      "select id, public from storage.buckets order by id",
    );
    expect(buckets.rows).toEqual([
      { id: "portfolio", public: false },
      { id: "project-media", public: false },
    ]);

    // Even on a project with no default grants, every API role gets the same table access
    // as on the old Lovable database (the script brings its own defaults).
    const grantsSql = `select grantee, table_name, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')
        and privilege_type <> 'MAINTAIN' order by 1, 2, 3`;
    const lovable = await testDb();
    expect((await db.query(grantsSql)).rows).toEqual((await lovable.query(grantsSql)).rows);

    // every speed index in docs/free-hosting/speed-indexes.sql is created
    const wanted = [...readFileSync(SPEED, "utf8").matchAll(/INDEX IF NOT EXISTS (\w+)/g)].map(
      (m) => m[1],
    );
    expect(wanted.length).toBeGreaterThan(5);
    const idx = await db.query<{ indexname: string }>(
      "select indexname from pg_indexes where schemaname = 'public'",
    );
    for (const n of wanted) expect(idx.rows.map((r) => r.indexname)).toContain(n);

    const owner = await createUser(db, "owner@example.test");
    const client = await createUser(db, "client@example.test");
    const admins = await db.query<{ user_id: string }>(
      "select user_id from public.user_roles where role = 'admin'",
    );
    expect(admins.rows.map((r) => r.user_id)).toEqual([owner]);
    expect(admins.rows.map((r) => r.user_id)).not.toContain(client);
  }, 60_000);
});
