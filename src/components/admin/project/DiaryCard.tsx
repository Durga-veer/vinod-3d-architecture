import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { aiDiaryPolish } from "@/lib/ai.functions";
import { ACCEPTED_PHOTO_TYPES, shrinkPhoto } from "@/lib/image-resize";
import { STAGES, type Stage } from "@/lib/payments";
import {
  addProjectPhotos,
  addProjectUpdate,
  deleteProjectPhoto,
  deleteProjectUpdate,
  MEDIA_BUCKET,
  setUpdateVisibility,
  type ProjectDetail,
} from "@/lib/projects.functions";
import { Card, Notice } from "./shared";
import { errText } from "./util";

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_PHOTOS = 12;

/** Site diary: short notes with photos straight from a phone, each shown to the client or not. */
export function DiaryCard({
  data,
  onSaved,
}: {
  data: ProjectDetail;
  onSaved: () => Promise<void>;
}) {
  const projectId = data.project.id;
  const addUpdate = useServerFn(addProjectUpdate);
  const addPhotos = useServerFn(addProjectPhotos);
  const [body, setBody] = useState("");
  const [stage, setStage] = useState<Stage | "">(data.project.stage as Stage);
  const [visible, setVisible] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const polish = useServerFn(aiDiaryPolish);
  const [polishing, setPolishing] = useState(false);
  const [original, setOriginal] = useState<string | null>(null);
  const busy = progress !== null;

  async function handlePost(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setProgress("Saving note…");
    try {
      const { id: updateId } = await addUpdate({
        data: { projectId, body, stage: stage || null, visibleToClient: visible },
      });

      // shrink → upload each photo into this project's folder, then record them together
      const uploaded: { path: string; caption: string }[] = [];
      const failed: string[] = [];
      for (const [i, f] of files.entries()) {
        setProgress(`Uploading photo ${i + 1} of ${files.length}…`);
        try {
          const blob = await shrinkPhoto(f);
          const ext = EXT[blob.type];
          if (!ext) throw new Error("unsupported type");
          const path = `${projectId}/${crypto.randomUUID()}.${ext}`;
          const { error } = await supabase.storage
            .from(MEDIA_BUCKET)
            .upload(path, blob, { contentType: blob.type, upsert: false });
          if (error) throw error;
          uploaded.push({ path, caption: "" });
        } catch {
          failed.push(f.name);
        }
      }
      if (uploaded.length) {
        await addPhotos({
          data: { projectId, updateId, visibleToClient: visible, photos: uploaded },
        });
      }

      setBody("");
      setOriginal(null);
      setFiles([]);
      await onSaved();
      setMsg(
        failed.length
          ? {
              kind: "error",
              text: `Posted, but ${failed.length} photo${failed.length > 1 ? "s" : ""} couldn't upload (${failed.join(", ")}). Try JPG or PNG.`,
            }
          : { kind: "ok", text: "Posted to the site diary." },
      );
    } catch (err) {
      setMsg({ kind: "error", text: errText(err) });
    } finally {
      setProgress(null);
    }
  }

  return (
    <Card title="Site diary">
      <form
        onSubmit={handlePost}
        className="grid gap-3 rounded-xl border border-border bg-background/40 p-4"
      >
        <label className="sr-only" htmlFor="diary-body">
          Site update
        </label>
        <textarea
          id="diary-body"
          required
          rows={3}
          maxLength={2000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="What happened on site today? e.g. First-floor columns cast, shuttering for the slab starts Monday."
          className="field text-sm"
        />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <select
            aria-label="Stage"
            value={stage}
            onChange={(e) => setStage(e.target.value as Stage | "")}
            className="field w-auto py-1.5 text-sm"
          >
            <option value="">No stage</option>
            {STAGES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 hover:border-primary">
            <span>📷 Add photos{files.length ? ` (${files.length})` : ""}</span>
            <input
              type="file"
              multiple
              accept={ACCEPTED_PHOTO_TYPES.join(",")}
              className="sr-only"
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS);
                setFiles(picked);
                e.target.value = "";
              }}
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={visible}
              onChange={(e) => setVisible(e.target.checked)}
            />
            Show to client
          </label>
          <button
            type="button"
            disabled={busy || polishing || body.trim().length < 3}
            onClick={async () => {
              setPolishing(true);
              setMsg(null);
              try {
                const r = await polish({ data: { note: body, stage: stage || null } });
                setOriginal(body);
                setBody(r.text);
              } catch (err) {
                setMsg({ kind: "error", text: errText(err) });
              } finally {
                setPolishing(false);
              }
            }}
            className="rounded-md border border-primary/50 px-3 py-1.5 text-primary hover:bg-primary/10 disabled:opacity-50"
            title="Rewrite the note as a clear update for the client (you can edit or undo it)"
          >
            {polishing ? "Polishing…" : "✨ Polish for client"}
          </button>
          {original !== null && (
            <button
              type="button"
              onClick={() => {
                setBody(original);
                setOriginal(null);
              }}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Undo
            </button>
          )}
          <button
            type="submit"
            disabled={busy}
            className="btn-shine ml-auto rounded-md bg-gradient-bronze px-4 py-2 font-semibold text-primary-foreground disabled:opacity-60"
          >
            {progress ?? "Post update"}
          </button>
        </div>
        {files.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {files.map((f) => f.name).join(", ")}. Photos are resized to 1920 px before upload.
          </p>
        )}
      </form>
      {msg && <Notice {...msg} />}

      <ol className="mt-5 space-y-4">
        {data.updates.length === 0 && (
          <li className="text-sm text-muted-foreground">No diary entries yet.</li>
        )}
        {data.updates.map((u) => (
          <DiaryEntry key={u.id} u={u} onSaved={onSaved} />
        ))}
      </ol>
    </Card>
  );
}

function DiaryEntry({
  u,
  onSaved,
}: {
  u: ProjectDetail["updates"][number];
  onSaved: () => Promise<void>;
}) {
  const setVisibility = useServerFn(setUpdateVisibility);
  const removeUpdate = useServerFn(deleteProjectUpdate);
  const removePhoto = useServerFn(deleteProjectPhoto);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await task();
      await onSaved();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-border bg-background/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {new Date(u.created_at).toLocaleString("en-IN", {
            dateStyle: "medium",
            timeStyle: "short",
          })}
          {u.stage && <> · {u.stage}</>}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(() => setVisibility({ data: { id: u.id, visible: !u.visible_to_client } }))
            }
            className={`rounded-full border px-2.5 py-0.5 ${u.visible_to_client ? "border-primary/50 text-primary" : "border-border"}`}
            title="Toggle whether the client sees this entry and its photos"
          >
            {u.visible_to_client ? "Visible to client" : "Internal only"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Delete this diary entry and its photos? This can't be undone."))
                void run(() => removeUpdate({ data: { id: u.id } }));
            }}
            className="rounded-full border border-destructive/40 px-2.5 py-0.5 text-red-300 hover:bg-destructive/10"
          >
            Delete
          </button>
        </div>
      </div>
      <p className="mt-2 whitespace-pre-line text-sm text-foreground">{u.body}</p>
      {u.project_photos.length > 0 && (
        <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {u.project_photos.map((ph) => (
            <li
              key={ph.id}
              className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-border bg-background"
            >
              {ph.url ? (
                <a href={ph.url} target="_blank" rel="noopener noreferrer">
                  <img
                    src={ph.url}
                    alt={ph.caption || "Site photo"}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </a>
              ) : (
                <span className="grid h-full place-items-center text-xs text-muted-foreground">
                  Unavailable
                </span>
              )}
              <button
                type="button"
                aria-label="Delete photo"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Delete this photo?"))
                    void run(() => removePhoto({ data: { id: ph.id } }));
                }}
                className="absolute right-1.5 top-1.5 rounded-full bg-background/80 px-2 py-0.5 text-xs opacity-0 transition group-hover:opacity-100 focus:opacity-100"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
    </li>
  );
}
