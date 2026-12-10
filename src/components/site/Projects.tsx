import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PROJECT_FILTERS, type Project, type ProjectFilter } from "@/config/site";
import { useReveal } from "@/hooks/use-scroll-effects";
import { tiltProps, vars } from "@/lib/motion";
import { SceneSection, SectionHeading } from "./section";
import { useSiteData } from "./SiteDataContext";

export function Projects({ reduced }: { reduced: boolean }) {
  const site = useSiteData();
  const [filter, setFilter] = useState<ProjectFilter>("All");
  const [open, setOpen] = useState<Project | null>(null);
  // stable, so the modal's focus/keyboard effect doesn't re-run on every render
  const close = useCallback(() => setOpen(null), []);
  // newly filtered-in cards need observing so they reveal
  useReveal(reduced, filter);

  const shown = filter === "All" ? site.projects : site.projects.filter((x) => x.cat === filter);

  return (
    <SceneSection id="projects">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <SectionHeading kicker="Projects" title="Featured work" />
        </div>
        <div
          role="group"
          aria-label="Filter projects by category"
          data-reveal
          className="reveal flex flex-wrap gap-2"
        >
          {PROJECT_FILTERS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={filter === c}
              onClick={() => setFilter(c)}
              className={`rounded-full border px-4 py-1.5 text-sm backdrop-blur transition ${filter === c ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/40 text-muted-foreground hover:border-primary hover:text-foreground"}`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {`Showing ${shown.length} ${filter === "All" ? "" : `${filter.toLowerCase()} `}project${shown.length === 1 ? "" : "s"}`}
      </p>
      <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((x, i) => (
          <div key={x.title} data-reveal className="reveal" style={vars({ "--i": i % 3 })}>
            <ProjectCard project={x} reduced={reduced} onOpen={() => setOpen(x)} />
          </div>
        ))}
      </div>
      {/* portalled: the section's depth transform would otherwise trap `position: fixed` */}
      {open && createPortal(<ProjectModal project={open} onClose={close} />, document.body)}
    </SceneSection>
  );
}

function ProjectCard({
  project: x,
  reduced,
  onOpen,
}: {
  project: Project;
  reduced: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={`${x.title}, ${x.cat}. View project details`}
      {...tiltProps(reduced, 16)}
      className="tilt-card project-card group relative block aspect-[4/3] w-full rounded-xl text-left shadow-depth"
    >
      <div className="absolute inset-0 overflow-hidden rounded-xl">
        {x.img ? (
          <img
            src={x.img}
            alt={x.title}
            width={1024}
            height={768}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full scale-110 object-cover transition-transform duration-700 group-hover:scale-100"
          />
        ) : (
          // project saved without a photo yet: plain panel instead of a broken image
          <div aria-hidden className="absolute inset-0 bg-card" />
        )}
        <div className="absolute inset-0 bg-overlay-text" />
        <span className="arch-grid" aria-hidden />
        <span className="card-sheen" aria-hidden />
        <span className="glare" />
      </div>
      <span className="corner corner-tl" aria-hidden />
      <span className="corner corner-br" aria-hidden />
      <div className="layer-3 absolute inset-x-0 bottom-0 p-5">
        <span className="text-xs uppercase tracking-widest text-primary">{x.cat}</span>
        <h3 className="mt-1 font-display text-xl">{x.title}</h3>
        <p className="text-sm text-muted-foreground">
          {x.loc} · {x.scale}
        </p>
      </div>
      <span className="layer-2 absolute right-4 top-4 rounded-full border border-primary/50 bg-background/60 px-3 py-1 text-xs text-primary opacity-0 backdrop-blur transition-opacity group-hover:opacity-100">
        View →
      </span>
      <span className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-primary/0 transition group-hover:ring-primary/60" />
    </button>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function ProjectModal({ project, onClose }: { project: Project; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // focus in, trap Tab inside, Esc closes, lock page scroll, restore focus on close
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "Tab" || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0],
        last = items[items.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      // preventScroll: "Enquire" jumps to #quote, so returning focus must not scroll back
      opener?.focus({ preventScroll: true });
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-modal-title"
      onClick={onClose}
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-md [perspective:1200px]"
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className="modal-panel w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-rim"
      >
        <div className="relative aspect-video">
          {project.img ? (
            <img
              src={project.img}
              alt={project.title}
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : (
            <div aria-hidden className="h-full w-full bg-card" />
          )}
          <div className="absolute inset-0 bg-overlay-text" />
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close project details"
            className="absolute right-3 top-3 rounded-full bg-background/80 px-3 py-1 text-sm"
          >
            ✕
          </button>
        </div>
        <div className="p-6">
          <span className="text-xs uppercase tracking-widest text-primary">{project.cat}</span>
          <h3 id="project-modal-title" className="mt-1 font-display text-2xl">
            {project.title}
          </h3>
          <p className="mt-2 text-muted-foreground">{project.desc}</p>
          <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
            {[
              ["Location", project.loc],
              ["Scale", project.scale],
              ["Value", project.value],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted-foreground">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <a
            href="#quote"
            onClick={onClose}
            className="btn-shine mt-6 inline-block rounded-md bg-gradient-bronze px-5 py-2.5 font-semibold text-primary-foreground"
          >
            Enquire about a similar project
          </a>
        </div>
      </div>
    </div>
  );
}
