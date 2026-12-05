/**
 * Supervisor messages on the business WhatsApp become site-diary entries (server only).
 * A text or voice note is written up by the AI into a hidden entry with office notes (or a
 * client-ready entry for supervisors set to auto-publish); photos sent within 30 minutes
 * join that entry. Material requests and problems alert the owner at once.
 *
 * Uses only existing tables: the staff list lives in `automation_settings.automations`
 * under `site_diary`, entries in `project_updates`/`project_photos`, files in `project-media`.
 */
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { voiceDiarySystem } from "@/lib/ai-prompts";
import { alertOwner, enqueueText } from "@/lib/automation.server";
import type { InboundMessage } from "@/lib/messaging/meta";
import { downloadMedia } from "@/lib/messaging/whatsapp.server";
import { STAGES } from "@/lib/payments";
import {
  entryBody,
  joinsRecentEntry,
  normalizeDiary,
  officeAlert,
  PHOTO_GROUP_MINUTES,
  pickSite,
  staffAck,
  type DiaryDraft,
  type StaffEntry,
  type StaffSite,
} from "@/lib/site-staff";

const BUCKET = "project-media";
const IMAGE_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_AUDIO_BYTES = 16 * 1024 * 1024;

async function sitesFor(staff: StaffEntry): Promise<StaffSite[]> {
  if (staff.projectIds.length === 0) return [];
  const [{ data: projects }, { data: recent }] = await Promise.all([
    db.from("client_projects").select("id, title, location").in("id", staff.projectIds),
    db
      .from("project_updates")
      .select("project_id, created_at")
      .in("project_id", staff.projectIds)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  return (projects ?? []).map((p) => ({
    id: p.id,
    title: p.title,
    location: p.location,
    lastUpdateAt: recent?.find((r) => r.project_id === p.id)?.created_at ?? null,
  }));
}

async function writeUp(note: string, sites: StaffSite[]): Promise<DiaryDraft> {
  const titles = sites.map((s) => s.title);
  try {
    const { runAiJson } = await import("@/lib/ai-run.server");
    const raw = await runAiJson<unknown>({
      feature: "voice_diary",
      actor: { clientKey: "system:site-diary" },
      system: voiceDiarySystem(STAGES, titles),
      prompt: `Supervisor's message:\n${note.slice(0, 6000)}`,
      maxTokens: 600,
    });
    return normalizeDiary(raw, note, STAGES, titles);
  } catch {
    return normalizeDiary(null, note, STAGES, titles);
  }
}

/** The supervisor's own entry from the last 30 minutes on this site, if any (for photos). */
async function recentEntry(projectId: string, staff: StaffEntry) {
  const since = new Date(Date.now() - PHOTO_GROUP_MINUTES * 60_000).toISOString();
  const { data } = await db
    .from("project_updates")
    .select("id, created_at, visible_to_client, body")
    .eq("project_id", projectId)
    .is("author_id", null)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5);
  const mine = `(via WhatsApp from ${staff.name})`;
  return (
    (data ?? []).find(
      (u) =>
        u.visible_to_client === staff.autoPublish &&
        joinsRecentEntry(u.created_at, new Date()) &&
        // a hidden entry names its supervisor, so two supervisors' photos never mix
        (u.visible_to_client || u.body.includes(mine)),
    ) ?? null
  );
}

async function createEntry(projectId: string, d: DiaryDraft, staff: StaffEntry) {
  const { data, error } = await db
    .from("project_updates")
    .insert({
      project_id: projectId,
      author_id: null,
      body: entryBody(d, staff.name, staff.autoPublish),
      stage: d.stage,
      visible_to_client: staff.autoPublish,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id;
}

/** Download a WhatsApp photo (sent as a photo or as a document) and store it privately. */
async function uploadPhoto(mediaId: string, projectId: string): Promise<string | null> {
  const file = await downloadMedia(mediaId);
  if (!file) return null;
  const mime = file.mime.split(";")[0]?.trim() ?? "";
  const ext = IMAGE_EXT[mime];
  if (!ext || file.bytes.byteLength > MAX_IMAGE_BYTES) return null;
  const path = `${projectId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await db.storage
    .from(BUCKET)
    .upload(path, file.bytes, { contentType: mime, upsert: false });
  if (error) {
    console.error("[site-diary] photo upload failed:", error.message);
    return null;
  }
  return path;
}

async function recordPhoto(
  path: string,
  projectId: string,
  updateId: string,
  visible: boolean,
  caption: string | null,
) {
  const { error } = await db.from("project_photos").insert({
    project_id: projectId,
    update_id: updateId,
    storage_path: path,
    caption: caption?.slice(0, 200) || null,
    visible_to_client: visible,
  });
  if (error) {
    await db.storage.from(BUCKET).remove([path]);
    console.error("[site-diary] photo record failed:", error.message);
    return false;
  }
  return true;
}

export async function handleStaffMessage(
  m: InboundMessage,
  staff: StaffEntry,
  conversationId: string,
  inboundId: string,
) {
  const reply = async (body: string) =>
    enqueueText({
      automation: "site_diary",
      dedupeKey: `staff:${m.id}`,
      to: m.from.replace(/\D/g, ""),
      toName: staff.name,
      body,
      conversationId,
      leadId: null,
    });

  const sites = await sitesFor(staff);
  if (sites.length === 0) {
    await reply(staffAck(null, null, 0));
    return;
  }

  // 1. what did they say? (text, a photo caption, or a transcribed voice note)
  const media = (m.kind === "image" || m.kind === "document") && m.mediaId ? m.mediaId : null;
  let note = m.kind === "text" || media ? (m.text ?? "").trim() : "";
  if (m.kind === "audio" && m.mediaId) {
    const audio = await downloadMedia(m.mediaId);
    if (audio && audio.bytes.byteLength <= MAX_AUDIO_BYTES) {
      try {
        const { transcribe } = await import("@/lib/ai-run.server");
        note = await transcribe(audio.bytes, audio.mime, { clientKey: "system:site-diary" });
        await db
          .from("inbound_messages")
          .update({ transcript: note.slice(0, 8000) })
          .eq("id", inboundId);
      } catch {
        note = "";
      }
    }
    if (!note) {
      await reply(
        "Sorry, I couldn't hear that voice note. Please send it again or type the update.",
      );
      return;
    }
  }
  if (!note && !media) {
    await reply("Please send a message, a voice note or photos for the site diary.");
    return;
  }

  // 2. which site
  const draft = note ? await writeUp(note, sites) : null;
  const site = pickSite(sites, draft?.site ?? null, note) ?? sites[0];
  if (!site) return;

  // 3. the photo first, so a failed download never leaves an empty "new photos" entry
  const photoPath = media ? await uploadPhoto(media, site.id) : null;
  if (media && !photoPath && !draft) {
    await reply(
      m.kind === "document"
        ? "That file isn't a photo I can save. Please send JPG or PNG photos."
        : "Sorry, I couldn't save that photo. Please send it again.",
    );
    return;
  }

  // 4. the entry: a new one for words, or the supervisor's recent one for extra photos
  let updateId: string;
  let isNew = false;
  const recent = !draft && photoPath ? await recentEntry(site.id, staff) : null;
  if (recent) updateId = recent.id;
  else {
    updateId = await createEntry(
      site.id,
      draft ??
        normalizeDiary(
          { work_done: "Site photos.", client_update: "New photos from your site." },
          "",
          STAGES,
          [],
        ),
      staff,
    );
    isNew = true;
  }
  if (draft) {
    const alert = officeAlert(draft);
    if (alert) await alertOwner(`${staff.name} (${site.title})`, alert, `site:${m.id}`);
  }

  let photos = 0;
  if (photoPath && (await recordPhoto(photoPath, site.id, updateId, staff.autoPublish, m.text)))
    photos = 1;

  // 5. confirm, once per entry (not for every photo of a batch)
  if (isNew) await reply(staffAck(draft, site.title, photos));
}
