import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { draftSocialPost, listPostCandidates } from "@/lib/site-staff.functions";
import { shareText, type SocialDraft } from "@/lib/site-staff";

/** Site photos turned into ready-to-share Instagram, Facebook and Google posts. */
export function PostsPanel() {
  const fetchList = useServerFn(listPostCandidates);
  const q = useQuery({ queryKey: ["admin-post-candidates"], queryFn: () => fetchList() });
  const rows = q.data ?? [];

  return (
    <div className="space-y-4">
      <div className="glass rounded-xl p-5 shadow-rim">
        <h2 className="font-display text-2xl">Posts from your sites</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Every diary entry with photos can become a post. Tap &quot;Write post&quot; for an English
          and Telugu caption, hashtags and a Google update, then Share (on your phone it opens
          Instagram, Facebook or WhatsApp with the photos) or Copy. Ask the client before posting
          photos of their home.
        </p>
      </div>
      {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {!q.isLoading && rows.length === 0 && (
        <p className="glass rounded-xl p-6 text-sm text-muted-foreground">
          No site photos in the last 60 days. Add photos to a project diary, or have your supervisor
          send them on WhatsApp.
        </p>
      )}
      <ul className="grid gap-4 lg:grid-cols-2">
        {rows.map((r) => (
          <PostCard key={r.id} entry={r} />
        ))}
      </ul>
    </div>
  );
}

type Candidate = Awaited<ReturnType<typeof listPostCandidates>>[number];

async function photoFiles(urls: string[]): Promise<File[]> {
  const files = await Promise.all(
    urls.map(async (u, i) => {
      const res = await fetch(u);
      if (!res.ok) return null;
      const blob = await res.blob();
      const ext = blob.type.split("/")[1] ?? "jpg";
      return new File([blob], `site-${i + 1}.${ext}`, { type: blob.type });
    }),
  );
  return files.filter((f): f is File => f !== null);
}

function PostCard({ entry }: { entry: Candidate }) {
  const draft = useServerFn(draftSocialPost);
  const [post, setPost] = useState<SocialDraft | null>(null);
  const [lang, setLang] = useState<"en" | "te">("en");
  const [busy, setBusy] = useState<"write" | "share" | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const caption = post ? (lang === "te" && post.captionTe ? post.captionTe : post.captionEn) : "";
  const full = post ? shareText({ caption_en: caption, hashtags: post.hashtags }) : "";

  async function write() {
    setBusy("write");
    setNote(null);
    try {
      setPost(await draft({ data: { id: entry.id } }));
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't write the post.");
    } finally {
      setBusy(null);
    }
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNote(`${what} copied.`);
    } catch {
      setNote("Couldn't copy. Select the text and copy it yourself.");
    }
  }

  async function share() {
    setBusy("share");
    setNote(null);
    try {
      const files = await photoFiles(entry.photos);
      const withFiles = { text: full, files };
      if (files.length && navigator.canShare?.(withFiles)) await navigator.share(withFiles);
      else if (typeof navigator.share === "function") await navigator.share({ text: full });
      else {
        await copy(full, "Caption");
        setNote(
          "Caption copied. Sharing photos works from your phone; on a computer, save the photos and upload them.",
        );
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setNote("Couldn't open sharing. Use Copy instead.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="glass flex flex-col rounded-xl p-4 shadow-rim">
      <p className="text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">{entry.project ?? "Site"}</span>
        {entry.stage && ` · ${entry.stage}`} ·{" "}
        {new Date(entry.createdAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}
        {!entry.shownToClient && " · not yet shown to client"}
      </p>
      <div className="mt-2 flex gap-2 overflow-x-auto">
        {entry.photos.map((u) => (
          <img
            key={u}
            src={u}
            alt=""
            loading="lazy"
            className="h-28 w-36 shrink-0 rounded-md object-cover"
          />
        ))}
      </div>
      <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{entry.text}</p>

      {post ? (
        <div className="mt-3 space-y-2 text-sm">
          <div className="flex gap-2 text-xs">
            {(["en", "te"] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                disabled={l === "te" && !post.captionTe}
                className={`rounded-md px-3 py-1 ${lang === l ? "bg-primary/15 text-primary" : "border border-border text-muted-foreground"}`}
              >
                {l === "en" ? "English" : "తెలుగు"}
              </button>
            ))}
          </div>
          <p className="whitespace-pre-line rounded-md bg-muted/40 p-3">{caption}</p>
          {post.hashtags && <p className="text-xs text-primary">{post.hashtags}</p>}
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={share}
              disabled={busy !== null}
              className="rounded-md bg-gradient-bronze px-3 py-1.5 font-semibold text-primary-foreground disabled:opacity-60"
            >
              {busy === "share" ? "Opening…" : "Share"}
            </button>
            <button
              type="button"
              onClick={() => copy(full, "Caption")}
              className="rounded-md border border-border px-3 py-1.5 hover:border-primary"
            >
              Copy caption
            </button>
            {post.googlePost && (
              <button
                type="button"
                onClick={() => copy(post.googlePost ?? "", "Google post")}
                className="rounded-md border border-border px-3 py-1.5 hover:border-primary"
              >
                Copy Google post
              </button>
            )}
            <button
              type="button"
              onClick={write}
              disabled={busy !== null}
              className="rounded-md border border-border px-3 py-1.5 hover:border-primary disabled:opacity-60"
            >
              {busy === "write" ? "Writing…" : "Write again"}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={write}
          disabled={busy !== null}
          className="mt-3 w-fit rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {busy === "write" ? "Writing…" : "Write post"}
        </button>
      )}
      {note && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {note}
        </p>
      )}
    </li>
  );
}
