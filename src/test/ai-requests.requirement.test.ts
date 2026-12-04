// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createUser, testDb } from "./db";

let db: PGlite;

beforeAll(async () => {
  db = await testDb();
});

describe("Only admins can read AI usage logs, and only the server can write them", () => {
  it("An admin can read AI usage entries", async () => {
    const admin = await createUser(db, "ai-admin-read@test.dev");
    await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [admin]);
    await db.query("insert into public.ai_requests (user_id, feature) values ($1, 'lead_assist')", [
      admin,
    ]);

    const { rows } = await asUser(db, admin, (tx) =>
      tx.query("select feature from public.ai_requests where user_id = $1", [admin]),
    );

    expect(rows).toEqual([{ feature: "lead_assist" }]);
  });

  it("A signed-in client cannot read their own AI usage entries", async () => {
    const client = await createUser(db, "ai-client-read@test.dev");
    await db.query(
      "insert into public.ai_requests (user_id, feature) values ($1, 'site_assistant')",
      [client],
    );

    const { rows } = await asUser(db, client, (tx) =>
      tx.query("select feature from public.ai_requests where user_id = $1", [client]),
    );

    expect(rows).toEqual([]);
  });

  it("A signed-out visitor cannot read AI usage entries", async () => {
    await expect(
      asUser(db, null, (tx) => tx.query("select id from public.ai_requests")),
    ).rejects.toThrow(/permission denied/);
  });

  it("An admin cannot insert an AI usage entry through client access", async () => {
    const admin = await createUser(db, "ai-admin-insert@test.dev");
    await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [admin]);

    await expect(
      asUser(db, admin, (tx) =>
        tx.query("insert into public.ai_requests (user_id, feature) values ($1, 'quote_wording')", [
          admin,
        ]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("A signed-in client cannot update an AI usage entry", async () => {
    const client = await createUser(db, "ai-client-update@test.dev");
    await db.query(
      "insert into public.ai_requests (user_id, feature) values ($1, 'diary_polish')",
      [client],
    );

    await expect(
      asUser(db, client, (tx) =>
        tx.query("update public.ai_requests set ok = false where user_id = $1", [client]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("A signed-in client cannot delete an AI usage entry", async () => {
    const client = await createUser(db, "ai-client-delete@test.dev");
    await db.query("insert into public.ai_requests (user_id, feature) values ($1, 'lead_assist')", [
      client,
    ]);

    await expect(
      asUser(db, client, (tx) =>
        tx.query("delete from public.ai_requests where user_id = $1", [client]),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});
