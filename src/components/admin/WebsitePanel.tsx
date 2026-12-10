import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  deletePortfolioProject,
  getAdminSiteData,
  savePortfolioProject,
  updateRateCard,
  updateSiteSettings,
} from "@/lib/site-data.functions";

const KEY = ["admin-site"];
const CATEGORIES = ["Residential", "Commercial", "Industrial", "Government"] as const;
const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

type AdminSite = Awaited<ReturnType<typeof getAdminSiteData>>;
type PortfolioRow = AdminSite["portfolio"][number];

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** Owner-editable website content: business details, estimator rates and the portfolio. */
export function WebsitePanel() {
  const fetchSite = useServerFn(getAdminSiteData);
  const q = useQuery({ queryKey: KEY, queryFn: () => fetchSite() });

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading website content…</p>;
  if (q.error || !q.data)
    return (
      <p className="text-sm text-destructive">Could not load website content: {errText(q.error)}</p>
    );

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Changes here go live on the homepage straight away.
      </p>
      {q.data.settings && <BusinessDetails settings={q.data.settings} />}
      <Rates rates={q.data.rates} />
      <Portfolio items={q.data.portfolio} />
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="glass rounded-2xl p-6 shadow-rim">
      <h2 className="font-display text-2xl">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Status({ ok, error }: { ok: string | null; error: string | null }) {
  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  if (ok)
    return (
      <p role="status" className="text-sm text-primary">
        {ok}
      </p>
    );
  return null;
}

// ---------- business details ----------

function BusinessDetails({ settings }: { settings: NonNullable<AdminSite["settings"]> }) {
  const qc = useQueryClient();
  const save = useServerFn(updateSiteSettings);
  const [phone, setPhone] = useState(settings.phone);
  const [label, setLabel] = useState(settings.phone_label);
  const [ghmc, setGhmc] = useState(settings.show_ghmc_badge);
  const [warranty, setWarranty] = useState(settings.show_warranty_badge);
  const [ok, setOk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setOk(null);
    setError(null);
    setBusy(true);
    try {
      await save({
        data: { phone, phoneLabel: label, showGhmcBadge: ghmc, showWarrantyBadge: warranty },
      });
      setOk("Saved. Calls and WhatsApp messages now go to this number.");
      await qc.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Business details">
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">Phone for calls and WhatsApp</span>
          <input
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/\s/g, ""))}
            pattern="\+[0-9]{7,19}"
            title="International format, no spaces: +919849012345"
            placeholder="+919849012345"
            className="field"
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">How it's shown on the site</span>
          <input
            required
            minLength={7}
            maxLength={25}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="+91 98490 12345"
            className="field"
          />
        </label>
        <fieldset className="grid gap-2 md:col-span-2">
          <legend className="text-sm text-muted-foreground">
            Trust badges. Switch one on only after confirming the claim is true: visitors read these
            as promises.
          </legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={ghmc} onChange={(e) => setGhmc(e.target.checked)} />
            Show "GHMC / HMDA compliant"
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={warranty}
              onChange={(e) => setWarranty(e.target.checked)}
            />
            Show "10-year structural warranty"
          </label>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3 md:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="rounded-md bg-gradient-bronze px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
          >
            {busy ? "Saving…" : "Save details"}
          </button>
          <Status ok={ok} error={error} />
        </div>
      </form>
    </Panel>
  );
}

// ---------- estimator rates ----------

function Rates({ rates }: { rates: AdminSite["rates"] }) {
  return (
    <Panel title="Estimator rates">
      <p className="mb-3 text-sm text-muted-foreground">
        ₹ per sq ft, plus the build time used for the timeline: base months + months per 1,000 sq
        ft. Estimates on the site start from ₹25 L, with no upper limit.
      </p>
      <div className="grid gap-3">
        {rates.map((r) => (
          <RateRow key={r.project_type} rate={r} />
        ))}
      </div>
    </Panel>
  );
}

function RateRow({ rate }: { rate: AdminSite["rates"][number] }) {
  const qc = useQueryClient();
  const save = useServerFn(updateRateCard);
  const [lo, setLo] = useState(String(rate.rate_lo));
  const [hi, setHi] = useState(String(rate.rate_hi));
  const [base, setBase] = useState(String(rate.base_months));
  const [perK, setPerK] = useState(String(rate.months_per_1000));
  const [ok, setOk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setOk(null);
    setError(null);
    if (Number(hi) < Number(lo)) return setError("High rate must be at least the low rate.");
    try {
      await save({
        data: {
          projectType: rate.project_type as "Villa" | "Commercial" | "Apartment" | "Renovation",
          rateLo: Number(lo),
          rateHi: Number(hi),
          baseMonths: Number(base),
          monthsPer1000: Number(perK),
        },
      });
      setOk("Saved");
      await qc.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      setError(errText(err));
    }
  }

  const num = (
    label: string,
    value: string,
    set: (v: string) => void,
    step: string,
    max: number,
  ) => (
    <label className="grid gap-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <input
        required
        type="number"
        min={0}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set(e.target.value)}
        className="field py-1.5 text-sm"
      />
    </label>
  );

  return (
    <form
      onSubmit={submit}
      className="grid items-end gap-3 rounded-xl border border-border p-4 sm:grid-cols-[8rem_repeat(4,1fr)_auto]"
    >
      <div className="font-display text-lg">{rate.project_type}</div>
      {num("Low ₹/sq ft", lo, setLo, "1", 100000)}
      {num("High ₹/sq ft", hi, setHi, "1", 100000)}
      {num("Base months", base, setBase, "0.5", 60)}
      {num("Months per 1,000 sq ft", perK, setPerK, "0.05", 20)}
      <div className="grid gap-1">
        <button
          type="submit"
          className="rounded-md border border-primary/60 px-4 py-2 text-sm text-primary hover:bg-primary/10"
        >
          Save
        </button>
        <Status ok={ok} error={error} />
      </div>
    </form>
  );
}

// ---------- portfolio ----------

type Draft = {
  id?: string;
  title: string;
  category: (typeof CATEGORIES)[number];
  location: string;
  scale: string;
  valueLabel: string;
  description: string;
  imagePath: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isPublished: boolean;
};

const EMPTY: Draft = {
  title: "",
  category: "Residential",
  location: "",
  scale: "",
  valueLabel: "",
  description: "",
  imagePath: null,
  imageUrl: null,
  sortOrder: 0,
  isPublished: true,
};

const toDraft = (p: PortfolioRow): Draft => ({
  id: p.id,
  title: p.title,
  category: p.category as Draft["category"],
  location: p.location,
  scale: p.scale,
  valueLabel: p.value_label,
  description: p.description,
  imagePath: p.image_path,
  imageUrl: p.image_url,
  sortOrder: p.sort_order,
  isPublished: p.is_published,
});

function Portfolio({ items }: { items: PortfolioRow[] }) {
  const qc = useQueryClient();
  const save = useServerFn(savePortfolioProject);
  const remove = useServerFn(deletePortfolioProject);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function togglePublished(p: PortfolioRow) {
    setError(null);
    try {
      const d = toDraft(p);
      await save({ data: { ...draftPayload(d), isPublished: !p.is_published } });
      await qc.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      setError(errText(err));
    }
  }

  async function del(p: PortfolioRow) {
    if (!window.confirm(`Delete "${p.title}" and its photo? This can't be undone.`)) return;
    setError(null);
    try {
      await remove({ data: { id: p.id } });
      await qc.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      setError(errText(err));
    }
  }

  return (
    <Panel title="Portfolio">
      <p className="mb-3 text-sm text-muted-foreground">
        {items.length === 0
          ? "No projects yet, so the homepage shows the built-in sample projects. Add your first real project and those samples are replaced."
          : "Published projects appear on the homepage, lowest sort number first."}
      </p>
      <div className="mb-4">
        <button
          type="button"
          onClick={() => setDraft({ ...EMPTY })}
          className="rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          + Add project
        </button>
      </div>
      <Status ok={null} error={error} />
      {draft && <PortfolioForm draft={draft} onDone={() => setDraft(null)} />}
      <div className="mt-4 grid gap-3">
        {items.map((p) => (
          <article
            key={p.id}
            className="flex flex-wrap items-center gap-4 rounded-xl border border-border p-3"
          >
            {p.image_url ? (
              <img
                src={p.image_url}
                alt=""
                className="h-16 w-24 shrink-0 rounded-md object-cover"
                loading="lazy"
              />
            ) : (
              <div className="h-16 w-24 shrink-0 rounded-md bg-card" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <div className="font-display text-lg">{p.title}</div>
              <div className="text-xs text-muted-foreground">
                {p.category} · {p.location} · sort {p.sort_order}
                {!p.is_published && " · hidden"}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => setDraft(toDraft(p))}
                className="rounded border border-border px-3 py-1.5 hover:border-primary"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => togglePublished(p)}
                className="rounded border border-border px-3 py-1.5 hover:border-primary"
              >
                {p.is_published ? "Hide" : "Publish"}
              </button>
              <button
                type="button"
                onClick={() => del(p)}
                className="rounded border border-destructive/50 px-3 py-1.5 text-destructive"
              >
                Delete
              </button>
            </div>
          </article>
        ))}
      </div>
    </Panel>
  );
}

const draftPayload = (d: Draft) => ({
  ...(d.id ? { id: d.id } : {}),
  title: d.title,
  category: d.category,
  location: d.location,
  scale: d.scale,
  valueLabel: d.valueLabel,
  description: d.description,
  imagePath: d.imagePath,
  sortOrder: d.sortOrder,
  isPublished: d.isPublished,
});

function PortfolioForm({ draft, onDone }: { draft: Draft; onDone: () => void }) {
  const qc = useQueryClient();
  const save = useServerFn(savePortfolioProject);
  const [d, setD] = useState<Draft>(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  async function upload(file: File) {
    setError(null);
    const ext = IMAGE_TYPES[file.type];
    if (!ext) return setError("Use a JPG, PNG or WebP photo.");
    if (file.size > MAX_IMAGE_BYTES) return setError("Photo must be 5 MB or smaller.");
    setBusy(true);
    try {
      const path = `projects/${crypto.randomUUID()}.${ext}`;
      const { error: err } = await supabase.storage
        .from("portfolio")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (err) throw err;
      // private bucket: preview through a short-lived signed link
      const { data, error: signErr } = await supabase.storage
        .from("portfolio")
        .createSignedUrl(path, 60 * 60);
      if (signErr) throw signErr;
      setD((x) => ({ ...x, imagePath: path, imageUrl: data.signedUrl }));
    } catch (err) {
      setError(`Upload failed: ${errText(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await save({ data: draftPayload(d) });
      await qc.invalidateQueries({ queryKey: KEY });
      onDone();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  const text = (k: "title" | "location" | "scale" | "valueLabel", label: string, max: number) => (
    <label className="grid gap-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <input
        required={k === "title"}
        maxLength={max}
        value={d[k]}
        onChange={(e) => set(k, e.target.value)}
        className="field"
      />
    </label>
  );

  return (
    <form
      onSubmit={submit}
      className="mt-2 grid gap-3 rounded-xl border border-primary/40 p-4 md:grid-cols-2"
    >
      <h3 className="font-display text-xl md:col-span-2">
        {d.id ? "Edit project" : "New project"}
      </h3>
      {text("title", "Title", 120)}
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">Category</span>
        <select
          value={d.category}
          onChange={(e) => set("category", e.target.value as Draft["category"])}
          className="field"
        >
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      {text("location", "Location (e.g. Jubilee Hills, Hyderabad)", 120)}
      {text("scale", "Scale (e.g. G+2 · 6,200 sq ft)", 80)}
      {text("valueLabel", "Value shown (e.g. ₹85 Lakhs)", 40)}
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">Sort order (lower shows first)</span>
        <input
          type="number"
          min={-1000}
          max={1000}
          value={d.sortOrder}
          onChange={(e) => set("sortOrder", Number(e.target.value))}
          className="field"
        />
      </label>
      <label className="grid gap-1 text-sm md:col-span-2">
        <span className="text-muted-foreground">Description</span>
        <textarea
          rows={3}
          maxLength={600}
          value={d.description}
          onChange={(e) => set("description", e.target.value)}
          className="field"
        />
      </label>
      <div className="grid gap-2 text-sm md:col-span-2">
        <span className="text-muted-foreground">Photo (JPG, PNG or WebP, up to 5 MB)</span>
        <div className="flex flex-wrap items-center gap-3">
          {d.imageUrl && (
            <img
              src={d.imageUrl}
              alt=""
              loading="lazy"
              decoding="async"
              className="h-20 w-28 rounded-md object-cover"
            />
          )}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
            }}
            className="text-xs"
          />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm md:col-span-2">
        <input
          type="checkbox"
          checked={d.isPublished}
          onChange={(e) => set("isPublished", e.target.checked)}
        />
        Show on the homepage
      </label>
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-gradient-bronze px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {busy ? "Please wait…" : "Save project"}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="rounded-md border border-border px-4 py-2.5 text-sm"
        >
          Cancel
        </button>
        <Status ok={null} error={error} />
      </div>
    </form>
  );
}
