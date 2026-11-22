import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import heroImg from "@/assets/hero-portal.jpg";
import villa from "@/assets/proj-villa.jpg";
import commercial from "@/assets/proj-commercial.jpg";
import industrial from "@/assets/proj-industrial.jpg";
import government from "@/assets/proj-government.jpg";
import apartment from "@/assets/proj-apartment.jpg";

// Placeholder Hyderabad number until the real one is confirmed.
const PHONE = "+919849012345";
const PHONE_LABEL = "+91 98490 12345";
const WA = `https://wa.me/${PHONE.replace("+", "")}`;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Vinod Constructions | Builders in Hyderabad, Telangana" },
      { name: "description", content: "30+ years building residential, commercial, industrial and government projects across Hyderabad & Telangana. ₹25 Lakhs – ₹1 Crore." },
      { property: "og:title", content: "Vinod Constructions | Builders in Hyderabad" },
      { property: "og:description", content: "Residential, commercial, industrial and government construction across Telangana for 30+ years." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type Cat = "Residential" | "Commercial" | "Industrial" | "Government";
const projects: { title: string; cat: Cat; img: string; loc: string; scale: string; value: string; desc: string }[] = [
  { title: "Jubilee Hills Villa", cat: "Residential", img: villa, loc: "Jubilee Hills, Hyderabad", scale: "G+2 · 6,200 sq ft", value: "₹85 Lakhs", desc: "Turnkey luxury villa with stone cladding, timber fins and full interior finishing." },
  { title: "Gachibowli Business Centre", cat: "Commercial", img: commercial, loc: "Gachibowli, Hyderabad", scale: "G+4 · 24,000 sq ft", value: "₹1 Crore", desc: "Office block with glazed facade, basement parking and structural steel canopy." },
  { title: "Patancheru Warehouse", cat: "Industrial", img: industrial, loc: "Patancheru, Sangareddy", scale: "32,000 sq ft PEB", value: "₹90 Lakhs", desc: "Pre-engineered steel warehouse with loading docks and heavy-duty flooring." },
  { title: "District Administrative Block", cat: "Government", img: government, loc: "Telangana", scale: "G+3 · Public works", value: "Govt. tender", desc: "Civil and structural works for a public administrative building, delivered to spec." },
  { title: "Kondapur Residency", cat: "Residential", img: apartment, loc: "Kondapur, Hyderabad", scale: "G+8 · 32 units", value: "₹1 Crore", desc: "Apartment tower structure with RCC frame, balconies and common amenities." },
];
const services = [
  ["Residential Villas", "Independent homes and villas, from foundation to handover."],
  ["Commercial Complexes", "Offices, showrooms and mixed-use buildings."],
  ["Industrial Structures", "Warehouses, sheds and factory buildings."],
  ["Apartment Towers", "Multi-storey RCC residential construction."],
  ["Civil Engineering", "Roads, drainage, infrastructure and government works."],
  ["Renovations", "Reconstruction, extensions and structural repairs."],
];
const acts = [["portal", "Enter"], ["services", "Services"], ["projects", "Projects"], ["quote", "Get a Quote"]] as const;

function useReducedMotion() {
  const [r, setR] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setR(m.matches);
    const f = () => setR(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return r;
}

function tilt(e: MouseEvent<HTMLElement>, off: boolean) {
  if (off) return;
  const el = e.currentTarget, b = el.getBoundingClientRect();
  const x = (e.clientX - b.left) / b.width - 0.5, y = (e.clientY - b.top) / b.height - 0.5;
  el.style.transform = `perspective(900px) rotateY(${x * 10}deg) rotateX(${-y * 10}deg) translateZ(8px)`;
}
const untilt = (e: MouseEvent<HTMLElement>) => { e.currentTarget.style.transform = ""; };

function Index() {
  const reduced = useReducedMotion();
  const heroRef = useRef<HTMLElement>(null);
  const [p, setP] = useState(0);
  const [filter, setFilter] = useState<"All" | Cat>("All");
  const [open, setOpen] = useState<(typeof projects)[number] | null>(null);

  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const h = heroRef.current?.offsetHeight ?? 1;
        setP(Math.min(1, Math.max(0, window.scrollY / h)));
      });
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => { window.removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, [reduced]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const shown = filter === "All" ? projects : projects.filter((x) => x.cat === filter);

  return (
    <div className="relative overflow-x-hidden bg-background text-foreground">
      {/* fixed 3D depth floor */}
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-0 [perspective:800px]">
        <div className="grid-floor absolute -bottom-1/3 left-1/2 h-[90vh] w-[220vw] -translate-x-1/2 opacity-40 [transform:rotateX(70deg)] [mask-image:linear-gradient(to_top,black,transparent)]" />
      </div>

      <header className="fixed inset-x-0 top-0 z-40 border-b border-border bg-background/80 backdrop-blur">
        <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <a href="#portal" className="font-display text-lg tracking-wide">Vinod <span className="text-primary">Constructions</span></a>
          <ul className="hidden gap-6 text-sm text-muted-foreground md:flex">
            {acts.slice(1).map(([id, l]) => <li key={id}><a className="hover:text-primary" href={`#${id}`}>{l}</a></li>)}
          </ul>
          <a href={`tel:${PHONE}`} className="rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground">Call now</a>
        </nav>
      </header>

      {/* ACT 1 — portal */}
      <section id="portal" ref={heroRef} className="relative flex min-h-[92vh] items-end overflow-hidden pt-16 [perspective:1200px]">
        <img src={heroImg} alt="Architectural portal opening onto a modern villa at dusk" width={1920} height={1088} fetchPriority="high"
          className="absolute inset-0 h-full w-full object-cover will-change-transform"
          style={{ transform: `scale(${1 + p * 0.6}) translateZ(0)`, opacity: 1 - p * 0.5 }} />
        <div className="absolute inset-0 bg-overlay-text" />
        <div aria-hidden className="absolute inset-[12%_18%_14%] rounded-sm border border-primary/50 shadow-rim"
          style={{ transform: `translateZ(${p * 600}px)`, opacity: 1 - p * 1.4 }} />
        <div className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-14" style={{ transform: `translateY(${p * -60}px)` }}>
          <p className="text-sm uppercase tracking-[0.3em] text-primary">Hyderabad · Telangana · Since 30+ years</p>
          <h1 className="mt-3 max-w-3xl font-display text-4xl leading-tight md:text-6xl">Building trust.<br />Delivering excellence.</h1>
          <p className="mt-4 max-w-xl text-muted-foreground">Complete construction and contracting for residential, commercial, industrial and government projects from ₹25 Lakhs to ₹1 Crore.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {acts.slice(1).map(([id, l], i) => (
              <a key={id} href={`#${id}`} className={i === 2 ? "rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground" : "rounded-md border border-border bg-card/60 px-5 py-3 backdrop-blur hover:border-primary"}>{l} →</a>
            ))}
          </div>
        </div>
      </section>

      {/* ACT 2 — services */}
      <section id="services" className="relative z-10 mx-auto max-w-6xl scroll-mt-16 px-4 py-16">
        <p className="text-sm uppercase tracking-[0.3em] text-primary">02 · Services</p>
        <h2 className="mt-2 font-display text-3xl md:text-4xl">What we build</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {services.map(([t, d], i) => (
            <article key={t} onMouseMove={(e) => tilt(e, reduced)} onMouseLeave={untilt}
              className="group relative rounded-lg border border-border bg-card p-6 shadow-depth transition-transform duration-200 hover:shadow-rim">
              <span className="font-display text-4xl text-primary/40">0{i + 1}</span>
              <h3 className="mt-3 text-lg font-semibold">{t}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{d}</p>
              <span className="absolute inset-x-6 bottom-0 h-px scale-x-0 bg-gradient-bronze transition-transform group-hover:scale-x-100" />
            </article>
          ))}
        </div>
      </section>

      {/* ACT 3 — projects */}
      <section id="projects" className="relative z-10 mx-auto max-w-6xl scroll-mt-16 px-4 py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm uppercase tracking-[0.3em] text-primary">03 · Projects</p>
            <h2 className="mt-2 font-display text-3xl md:text-4xl">Featured work</h2>
          </div>
          <div role="tablist" className="flex flex-wrap gap-2">
            {(["All", "Residential", "Commercial", "Industrial", "Government"] as const).map((c) => (
              <button key={c} role="tab" aria-selected={filter === c} onClick={() => setFilter(c)}
                className={`rounded-full border px-4 py-1.5 text-sm transition ${filter === c ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:border-primary hover:text-foreground"}`}>{c}</button>
            ))}
          </div>
        </div>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((x) => (
            <button key={x.title} onClick={() => setOpen(x)} onMouseMove={(e) => tilt(e, reduced)} onMouseLeave={untilt}
              className="group relative aspect-[4/3] overflow-hidden rounded-lg text-left shadow-depth transition-transform duration-200 hover:shadow-rim">
              <img src={x.img} alt={x.title} width={1024} height={768} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
              <div className="absolute inset-0 bg-overlay-text" />
              <div className="absolute inset-x-0 bottom-0 p-5">
                <span className="text-xs uppercase tracking-widest text-primary">{x.cat}</span>
                <h3 className="mt-1 font-display text-xl">{x.title}</h3>
                <p className="text-sm text-muted-foreground">{x.loc} · {x.scale}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* ACT 4 — value + quote */}
      <section id="quote" className="relative z-10 mx-auto max-w-6xl scroll-mt-16 px-4 py-16">
        <p className="text-sm uppercase tracking-[0.3em] text-primary">04 · Why Vinod Constructions</p>
        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
          {[["30+", "Years building"], ["Hyderabad", "& Telangana coverage"], ["₹25L–₹1Cr", "Project range"], ["Govt.", "Project experience"]].map(([a, b]) => (
            <div key={b} className="rounded-lg border border-border bg-card p-5 shadow-depth">
              <div className="font-display text-2xl text-primary md:text-3xl">{a}</div>
              <div className="mt-1 text-sm text-muted-foreground">{b}</div>
            </div>
          ))}
        </div>
        <div className="mt-8 grid gap-6 rounded-xl border border-border bg-card p-6 shadow-rim md:grid-cols-2 md:p-10">
          <div>
            <h2 className="font-display text-3xl">Start your project</h2>
            <p className="mt-2 text-muted-foreground">Quality materials, engineered structures and on-time handover. Tell us what you're planning and we'll reply with an estimate.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href={WA} target="_blank" rel="noreferrer" className="rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground">WhatsApp us</a>
              <a href={`tel:${PHONE}`} className="rounded-md border border-border px-5 py-3 hover:border-primary">Call {PHONE_LABEL}</a>
            </div>
          </div>
          <form className="grid gap-3" onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const msg = `Quote request\nName: ${f.get("name")}\nPhone: ${f.get("phone")}\nType: ${f.get("type")}\nDetails: ${f.get("details")}`;
            window.open(`${WA}?text=${encodeURIComponent(msg)}`, "_blank");
          }}>
            <input required name="name" placeholder="Your name" className="rounded-md border border-input bg-background px-4 py-3 placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring" />
            <input required name="phone" type="tel" placeholder="Phone number" className="rounded-md border border-input bg-background px-4 py-3 placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring" />
            <select name="type" className="rounded-md border border-input bg-background px-4 py-3 focus:outline-none focus:ring-2 focus:ring-ring">
              {["Residential", "Commercial", "Industrial", "Apartment", "Government / Civil", "Renovation"].map((o) => <option key={o}>{o}</option>)}
            </select>
            <textarea name="details" rows={3} placeholder="Location, plot size, budget…" className="rounded-md border border-input bg-background px-4 py-3 placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring" />
            <button className="rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground">Request a quote</button>
          </form>
        </div>
      </section>

      <footer className="relative z-10 border-t border-border py-6 text-center text-sm text-muted-foreground">
        © {new Date().getFullYear()} Vinod Constructions · Hyderabad, Telangana
      </footer>

      {open && (
        <div role="dialog" aria-modal aria-label={open.title} onClick={() => setOpen(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-background/85 p-4 backdrop-blur">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-card shadow-rim">
            <div className="relative aspect-video">
              <img src={open.img} alt={open.title} className="h-full w-full object-cover" />
              <div className="absolute inset-0 bg-overlay-text" />
              <button onClick={() => setOpen(null)} aria-label="Close" className="absolute right-3 top-3 rounded-full bg-background/80 px-3 py-1 text-sm">✕</button>
            </div>
            <div className="p-6">
              <span className="text-xs uppercase tracking-widest text-primary">{open.cat}</span>
              <h3 className="mt-1 font-display text-2xl">{open.title}</h3>
              <p className="mt-2 text-muted-foreground">{open.desc}</p>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                {[["Location", open.loc], ["Scale", open.scale], ["Value", open.value]].map(([k, v]) => (
                  <div key={k}><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>
                ))}
              </dl>
              <a href="#quote" onClick={() => setOpen(null)} className="mt-6 inline-block rounded-md bg-gradient-bronze px-5 py-2.5 font-semibold text-primary-foreground">Enquire about a similar project</a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
