import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildFollowUps, type FollowUpInput } from "@/lib/followups";

/** Everything the admin should act on today (leads, quotes, payments, late stages). */
export const getFollowUps = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = context.supabase;
    const { data: isAdmin } = await db.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Forbidden");

    const [leads, quotes, projects] = await Promise.all([
      db
        .from("enquiry_leads")
        .select("id, name, phone, project_type, status, created_at")
        .in("status", ["new", "contacted"])
        .order("created_at", { ascending: true })
        .limit(200),
      db
        .from("quotes")
        .select("id, quote_number, client_name, client_phone, status, sent_at, valid_until")
        .eq("status", "sent")
        .limit(200),
      db
        .from("client_projects")
        .select(
          "id, title, stage, client_user_id, quote_id, project_payments(id, label, amount, due_date, paid_on), project_milestones(title, planned_date, completed_on)",
        )
        .neq("stage", "Handover")
        .limit(100),
    ]);
    for (const r of [leads, quotes, projects])
      if (r.error) {
        console.error("[followups] read failed:", r.error.message);
        throw new Error("Couldn't load today's follow-ups.");
      }

    // phone to nudge about a payment: the linked client account, else the quote's client
    const rows = projects.data ?? [];
    const userIds = [...new Set(rows.flatMap((p) => (p.client_user_id ? [p.client_user_id] : [])))];
    const quoteIds = [...new Set(rows.flatMap((p) => (p.quote_id ? [p.quote_id] : [])))];
    const [profiles, projectQuotes] = await Promise.all([
      userIds.length
        ? db.from("profiles").select("id, phone").in("id", userIds)
        : Promise.resolve({ data: [] as { id: string; phone: string | null }[] }),
      quoteIds.length
        ? db.from("quotes").select("id, client_phone").in("id", quoteIds)
        : Promise.resolve({ data: [] as { id: string; client_phone: string }[] }),
    ]);
    const phoneByUser = new Map((profiles.data ?? []).map((p) => [p.id, p.phone]));
    const phoneByQuote = new Map((projectQuotes.data ?? []).map((q) => [q.id, q.client_phone]));

    const input: FollowUpInput = {
      leads: leads.data ?? [],
      quotes: quotes.data ?? [],
      payments: rows.flatMap((p) => {
        const phone =
          (p.client_user_id && phoneByUser.get(p.client_user_id)) ||
          (p.quote_id && phoneByQuote.get(p.quote_id)) ||
          null;
        return p.project_payments.map((x) => ({
          ...x,
          amount: Number(x.amount),
          project_id: p.id,
          project_title: p.title,
          client_phone: phone,
        }));
      }),
      milestones: rows.flatMap((p) =>
        p.project_milestones.map((m) => ({
          ...m,
          project_id: p.id,
          project_title: p.title,
          project_stage: p.stage,
        })),
      ),
    };
    return buildFollowUps(input);
  });
