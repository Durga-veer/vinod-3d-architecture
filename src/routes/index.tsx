import { createFileRoute } from "@tanstack/react-router";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
import heroImg from "@/assets/hero-portal.jpg";
import villa from "@/assets/proj-villa.jpg";
import commercial from "@/assets/proj-commercial.jpg";
import industrial from "@/assets/proj-industrial.jpg";
import government from "@/assets/proj-government.jpg";
import apartment from "@/assets/proj-apartment.jpg";

const Scene3D = lazy(() => import("@/components/Scene3D"));

// Placeholder Hyderabad number until the real one is confirmed.
const PHONE = "+919849012345";
const PHONE_LABEL = "+91 98490 12345";
const WA = `https://wa.me/${PHONE.replace("+", "")}`;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Vinod Constructions | Builders in Hyderabad, Telangana" },
      {
        name: "description",
        content:
          "30+ years building residential, commercial, industrial and government projects across Hyderabad & Telangana. ₹25 Lakhs – ₹1 Crore.",
      },
      { property: "og:title", content: "Vinod Constructions | Builders in Hyderabad" },
      {
        property: "og:description",
        content:
          "Residential, commercial, industrial and government construction across Telangana for 30+ years.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type Cat = "Residential" | "Commercial" | "Industrial" | "Government";
const projects: {
  title: string;
  cat: Cat;
  img: string;
  loc: string;
  scale: string;
  value: string;
  desc: string;
}[] = [
  {
    title: "Jubilee Hills Villa",
    cat: "Residential",
    img: villa,
    loc: "Jubilee Hills, Hyderabad",
    scale: "G+2 · 6,200 sq ft",
    value: "₹85 Lakhs",
    desc: "Turnkey luxury villa with stone cladding, timber fins and full interior finishing.",
  },
  {
    title: "Gachibowli Business Centre",
    cat: "Commercial",
    img: commercial,
    loc: "Gachibowli, Hyderabad",
    scale: "G+4 · 24,000 sq ft",
    value: "₹1 Crore",
    desc: "Office block with glazed facade, basement parking and structural steel canopy.",
  },
  {
    title: "Patancheru Warehouse",
    cat: "Industrial",
    img: industrial,
    loc: "Patancheru, Sangareddy",
    scale: "32,000 sq ft PEB",
    value: "₹90 Lakhs",
    desc: "Pre-engineered steel warehouse with loading docks and heavy-duty flooring.",
  },
  {
    title: "District Administrative Block",
    cat: "Government",
    img: government,
    loc: "Telangana",
    scale: "G+3 · Public works",
    value: "Govt. tender",
    desc: "Civil and structural works for a public administrative building, delivered to spec.",
  },
  {
    title: "Kondapur Residency",
    cat: "Residential",
    img: apartment,
    loc: "Kondapur, Hyderabad",
    scale: "G+8 · 32 units",
    value: "₹1 Crore",
    desc: "Apartment tower structure with RCC frame, balconies and common amenities.",
  },
];
const services = [
  ["Residential Villas", "Independent homes and villas, from foundation to handover."],
  ["Commercial Complexes", "Offices, showrooms and mixed-use buildings."],
  ["Industrial Structures", "Warehouses, sheds and factory buildings."],
  ["Apartment Towers", "Multi-storey RCC residential construction."],
  ["Civil Engineering", "Roads, drainage, infrastructure and government works."],
  ["Renovations", "Reconstruction, extensions and structural repairs."],
];
const nav = [
  ["services", "Services"],
  ["projects", "Projects"],
  ["estimate", "Estimate"],
  ["quote", "Contact"],
] as const;
const heroCtas = [
  ["services", "Services"],
  ["projects", "Projects"],
  ["quote", "Get a Quote"],
] as const;
const ribbon = [
  "Premium Villas",
  "Residences",
  "Commercial",
  "Industrial",
  "Government",
  "Apartments",
  "Renovation",
];

// TODO(client): confirm both claims before launch. They're shown as promises to visitors.
const badges = [
  {
    t: "GHMC / HMDA compliant",
    d: "Plans and construction aligned with Hyderabad approval norms.",
    icon: "shield",
  },
  {
    t: "10-year structural warranty",
    d: "Written cover on the RCC structure after handover.",
    icon: "seal",
  },
] as const;

// TODO(client): placeholder ₹/sq ft rates and timelines until the client shares real ones.
const RATES = {
  Villa: { lo: 2600, hi: 3400, base: 8, perK: 1.3 },
  Commercial: { lo: 2200, hi: 3000, base: 9, perK: 1.1 },
  Apartment: { lo: 2000, hi: 2700, base: 11, perK: 1.4 },
  Renovation: { lo: 1000, hi: 1700, base: 3, perK: 0.7 },
} as const;
type RateKey = keyof typeof RATES;
const MIN_BUDGET = 25e5,
  MAX_BUDGET = 1e7;
const inr = (v: number) => (v >= 1e7 ? "₹1 Cr" : `₹${Math.round(v / 1e5)} L`);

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

/** Cursor-tracked 3D tilt with a moving glare; children with `.layer-*` pop out in Z. */
function tilt(e: MouseEvent<HTMLElement>, off: boolean, max = 12) {
  if (off) return;
  const el = e.currentTarget,
    b = el.getBoundingClientRect();
  const x = (e.clientX - b.left) / b.width,
    y = (e.clientY - b.top) / b.height;
  el.style.transform = `perspective(1000px) rotateY(${(x - 0.5) * max}deg) rotateX(${(0.5 - y) * max}deg) translateZ(14px)`;
  el.style.setProperty("--gx", `${x * 100}%`);
  el.style.setProperty("--gy", `${y * 100}%`);
}
const untilt = (e: MouseEvent<HTMLElement>) => {
  e.currentTarget.style.transform = "";
};

/** Buttons drift toward the cursor. */
function magnet(e: MouseEvent<HTMLElement>, off: boolean) {
  if (off) return;
  const el = e.currentTarget,
    b = el.getBoundingClientRect();
  const x = e.clientX - b.left - b.width / 2,
    y = e.clientY - b.top - b.height / 2;
  el.style.transform = `translate3d(${x * 0.25}px, ${y * 0.35}px, 0)`;
}

/** Full-screen pause over the 3D scene that pins the construction story to a stage. */
function Interlude({
  p,
  n,
  title,
  text,
  points,
  align = "left",
}: {
  p: number;
  n: string;
  title: string;
  text: string;
  points: string[];
  align?: "left" | "right";
}) {
  return (
    <section
      data-stage-p={p}
      aria-label={`Stage ${n}: ${title}`}
      className="relative z-10 flex min-h-[92svh] items-end pb-28 md:items-center md:pb-0"
    >
      <div
        className={`mx-auto flex w-full max-w-6xl px-4 ${align === "right" ? "md:justify-end" : ""}`}
      >
        <div data-reveal className="reveal interlude max-w-md">
          <p className="text-xs uppercase tracking-[0.35em] text-primary">Stage {n} / 07</p>
          <h2 className="mt-3 font-display text-3xl leading-tight md:text-6xl">{title}</h2>
          <p className="mt-3 text-sm text-foreground/85 md:text-base">{text}</p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {points.map((pt) => (
              <li
                key={pt}
                className="rounded-full border border-primary/40 bg-background/50 px-3 py-1 text-xs backdrop-blur"
              >
                {pt}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** Eases a displayed number toward its target so estimates count rather than jump. */
function useTween(value: number, off: boolean) {
  const [v, setV] = useState(value);
  const cur = useRef(value);
  useEffect(() => {
    if (off) {
      cur.current = value;
      setV(value);
      return;
    }
    let raf = 0;
    const from = cur.current,
      t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 450);
      cur.current = from + (value - from) * (1 - Math.pow(1 - k, 3));
      setV(cur.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, off]);
  return v;
}

function Estimator({ reduced }: { reduced: boolean }) {
  const [type, setType] = useState<RateKey>("Villa");
  const [area, setArea] = useState(3000);
  const r = RATES[type];
  const rawLo = area * r.lo,
    rawHi = area * r.hi;
  const lo = Math.min(MAX_BUDGET, Math.max(MIN_BUDGET, rawLo));
  const hi = Math.min(MAX_BUDGET, Math.max(MIN_BUDGET, rawHi));
  const months = Math.round(r.base + (area / 1000) * r.perK);
  const tLo = useTween(lo, reduced),
    tHi = useTween(hi, reduced);
  const range = lo === hi ? inr(lo) : `${inr(lo)} – ${inr(hi)}`;
  const fill = ((area - 1000) / 5000) * 100;
  const left = ((tLo - MIN_BUDGET) / (MAX_BUDGET - MIN_BUDGET)) * 100;
  const width = Math.max(2, ((tHi - tLo) / (MAX_BUDGET - MIN_BUDGET)) * 100);
  const msg = `Hi Vinod Constructions, I used the cost estimator on your website.\nProject: ${type}\nBuilt-up area: ${area.toLocaleString("en-IN")} sq ft\nEstimate: ${range}\nTimeline: about ${months}–${months + 2} months\nPlease share a detailed quote.`;

  return (
    <div className="glass estimator relative overflow-hidden rounded-2xl p-6 shadow-rim md:p-10">
      <span className="arch-grid" aria-hidden />
      <div className="relative grid gap-8 md:grid-cols-[1.1fr_1fr]">
        <div>
          <h3 className="font-display text-3xl md:text-4xl">Hyderabad cost estimator</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Pick a project type and built-up area for an indicative budget and timeline.
          </p>
          <div
            role="radiogroup"
            aria-label="Project type"
            className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4"
          >
            {(Object.keys(RATES) as RateKey[]).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={type === k}
                onClick={() => setType(k)}
                className={`rounded-lg border px-3 py-2.5 text-sm transition ${type === k ? "border-primary bg-primary/15 text-foreground shadow-rim" : "border-border bg-background/40 text-muted-foreground hover:border-primary/60 hover:text-foreground"}`}
              >
                {k}
              </button>
            ))}
          </div>
          <div className="mt-8">
            <div className="flex items-baseline justify-between">
              <label htmlFor="area" className="text-sm text-muted-foreground">
                Built-up area
              </label>
              <span className="font-display text-2xl">
                {area.toLocaleString("en-IN")}{" "}
                <span className="text-sm text-muted-foreground">sq ft</span>
              </span>
            </div>
            <input
              id="area"
              type="range"
              min={1000}
              max={6000}
              step={100}
              value={area}
              onChange={(e) => setArea(Number(e.target.value))}
              className="range mt-3 w-full"
              style={{ "--fill": `${fill}%` } as CSSProperties}
            />
            <div className="mt-1 flex justify-between text-xs text-muted-foreground">
              <span>1,000</span>
              <span>6,000</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-primary/25 bg-background/50 p-6">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-primary">Estimated budget</p>
            <p
              className="mt-2 font-display text-4xl text-gradient-bronze md:text-5xl"
              aria-live="polite"
            >
              {tLo === tHi ? inr(tLo) : `${inr(tLo)} – ${inr(tHi)}`}
            </p>
            <div className="relative mt-5 h-2 rounded-full bg-primary/15" aria-hidden>
              <div
                className="absolute inset-y-0 rounded-full bg-gradient-bronze shadow-rim"
                style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }}
              />
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
              <span>₹25 L</span>
              <span>₹1 Cr</span>
            </div>
            <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Timeline</dt>
                <dd className="font-display text-xl">
                  {months}–{months + 2} months
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Rate range</dt>
                <dd className="font-display text-xl">
                  ₹{r.lo.toLocaleString("en-IN")}–{r.hi.toLocaleString("en-IN")}
                  <span className="text-xs text-muted-foreground"> /sq ft</span>
                </dd>
              </div>
            </dl>
            {rawHi > MAX_BUDGET && (
              <p className="mt-4 text-xs text-primary">
                Higher specifications can go beyond ₹1 Cr. We'll quote those personally.
              </p>
            )}
            {rawLo < MIN_BUDGET && (
              <p className="mt-4 text-xs text-primary">Our projects start from ₹25 Lakhs.</p>
            )}
          </div>
          <a
            href={`${WA}?text=${encodeURIComponent(msg)}`}
            target="_blank"
            rel="noreferrer"
            onMouseMove={(e) => magnet(e, reduced)}
            onMouseLeave={untilt}
            className="btn-shine mt-6 inline-flex items-center justify-center gap-2 rounded-md bg-gradient-bronze px-5 py-3 text-center font-semibold text-primary-foreground transition-transform duration-300 ease-out"
          >
            <WhatsAppIcon /> Enquire on WhatsApp with this estimate
          </a>
        </div>
      </div>
      <p className="relative mt-6 text-xs text-muted-foreground">
        Indicative only, based on typical Hyderabad construction rates. Final pricing depends on
        site, specifications and approvals.
      </p>
    </div>
  );
}

const WhatsAppIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 12 12 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
  </svg>
);
const PhoneIcon = () => (
  <svg
    viewBox="0 0 24 24"
    className="h-5 w-5"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    aria-hidden
  >
    <path
      d="M5 3h3l2 5-2.5 1.5a11 11 0 0 0 5 5L14 12l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2Z"
      strokeLinejoin="round"
    />
  </svg>
);
const BadgeIcon = ({ kind }: { kind: "shield" | "seal" }) =>
  kind === "shield" ? (
    <svg
      viewBox="0 0 48 48"
      className="h-12 w-12"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      aria-hidden
    >
      <path d="M24 4 7 10v12c0 11 7.3 18.6 17 22 9.7-3.4 17-11 17-22V10L24 4Z" />
      <path d="m16 24 6 6 11-12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 48 48"
      className="h-12 w-12"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      aria-hidden
    >
      <circle cx="24" cy="20" r="13" />
      <circle cx="24" cy="20" r="9" strokeDasharray="2 2.5" />
      <path d="m17 31-3 13 10-5 10 5-3-13" strokeLinejoin="round" />
      <text
        x="24"
        y="24"
        textAnchor="middle"
        fontSize="10"
        fill="currentColor"
        stroke="none"
        fontFamily="serif"
      >
        10
      </text>
    </svg>
  );

function Index() {
  const reduced = useReducedMotion();
  const heroRef = useRef<HTMLElement>(null);
  const heroImgRef = useRef<HTMLImageElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const heroTextRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [filter, setFilter] = useState<"All" | Cat>("All");
  const [open, setOpen] = useState<(typeof projects)[number] | null>(null);

  useEffect(() => setMounted(true), []);

  // Scroll-driven 3D: hero portal zoom, section depth tilt, ribbon, progress bar.
  // Writes styles directly so scrolling never re-renders React.
  useEffect(() => {
    let raf = 0;
    const depth = Array.from(document.querySelectorAll<HTMLElement>("[data-depth]"));
    const run = () => {
      raf = 0;
      const vh = window.innerHeight,
        y = window.scrollY;
      const total = document.documentElement.scrollHeight - vh;
      if (barRef.current) barRef.current.style.transform = `scaleX(${total > 0 ? y / total : 0})`;
      if (reduced) return;
      const h = heroRef.current?.offsetHeight ?? 1;
      const p = Math.min(1, Math.max(0, y / h));
      if (heroImgRef.current) {
        heroImgRef.current.style.transform = `scale(${1.05 + p * 0.7}) translateZ(0)`;
        heroImgRef.current.style.opacity = String(1 - p * 1.15);
      }
      if (frameRef.current) {
        frameRef.current.style.transform = `translateZ(${p * 700}px) rotateX(${p * 8}deg)`;
        frameRef.current.style.opacity = String(1 - p * 1.6);
      }
      if (heroTextRef.current) {
        heroTextRef.current.style.transform = `translate3d(0, ${p * -90}px, ${p * -200}px) rotateX(${p * 18}deg)`;
        heroTextRef.current.style.opacity = String(1 - p * 1.3);
      }
      for (const el of depth) {
        const r = el.getBoundingClientRect();
        const t = Math.max(
          -1,
          Math.min(1, (r.top + r.height / 2 - vh / 2) / ((vh + r.height) / 2)),
        );
        el.style.transform = `perspective(1600px) rotateX(${t * 9}deg) translateZ(${-Math.abs(t) * 140}px) scale(${1 - Math.abs(t) * 0.04})`;
      }
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(run);
    };
    run();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, [reduced]);

  // Scroll reveal: elements fly in from depth as they enter the viewport.
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>("[data-reveal]:not([data-in])");
    if (reduced) {
      els.forEach((el) => el.setAttribute("data-in", ""));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.setAttribute("data-in", "");
            io.unobserve(e.target);
          }
      },
      { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [reduced, filter]);

  // Cursor spotlight + hero mouse parallax.
  useEffect(() => {
    if (reduced || !window.matchMedia("(pointer: fine)").matches) return;
    const root = document.documentElement;
    const mv = (e: PointerEvent) => {
      if (glowRef.current)
        glowRef.current.style.transform = `translate3d(${e.clientX - 300}px, ${e.clientY - 300}px, 0)`;
      root.style.setProperty("--mx", String(e.clientX / window.innerWidth - 0.5));
      root.style.setProperty("--my", String(e.clientY / window.innerHeight - 0.5));
    };
    window.addEventListener("pointermove", mv, { passive: true });
    return () => window.removeEventListener("pointermove", mv);
  }, [reduced]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const shown = filter === "All" ? projects : projects.filter((x) => x.cat === filter);

  return (
    <div className="relative overflow-x-clip bg-background text-foreground">
      {mounted && (
        <Suspense fallback={null}>
          <Scene3D reduced={reduced} />
        </Suspense>
      )}
      <div
        ref={glowRef}
        aria-hidden
        className="cursor-glow pointer-events-none fixed left-0 top-0 z-[1] hidden h-[600px] w-[600px] rounded-full md:block"
      />

      <header className="fixed inset-x-0 top-0 z-40 border-b border-border bg-background/60 backdrop-blur-xl">
        <div
          ref={barRef}
          className="absolute inset-x-0 bottom-0 h-px origin-left scale-x-0 bg-gradient-bronze"
        />
        <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <a href="#portal" className="font-display text-lg tracking-wide">
            Vinod <span className="text-primary">Constructions</span>
          </a>
          <ul className="hidden gap-6 text-sm text-muted-foreground md:flex">
            {nav.map(([id, l]) => (
              <li key={id}>
                <a className="nav-link hover:text-foreground" href={`#${id}`}>
                  {l}
                </a>
              </li>
            ))}
          </ul>
          <a
            href={`tel:${PHONE}`}
            onMouseMove={(e) => magnet(e, reduced)}
            onMouseLeave={untilt}
            className="btn-shine rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground transition-transform duration-300 ease-out"
          >
            Call now
          </a>
        </nav>
      </header>

      {/* ACT 1 — portal */}
      <section
        id="portal"
        ref={heroRef}
        className="relative z-10 flex min-h-[100svh] items-end overflow-hidden pt-16 [perspective:1200px]"
      >
        <img
          ref={heroImgRef}
          src={heroImg}
          alt="Architectural portal opening onto a modern villa at dusk"
          width={1920}
          height={1088}
          fetchPriority="high"
          className="hero-img absolute inset-0 h-full w-full object-cover will-change-transform"
        />
        <div className="absolute inset-0 bg-overlay-text" />
        <div
          ref={frameRef}
          aria-hidden
          className="absolute inset-[12%_18%_14%] will-change-transform [transform-style:preserve-3d]"
        >
          <div className="portal-frame absolute inset-0 rounded-sm border border-primary/60 shadow-rim" />
          <div className="portal-frame absolute inset-[6%] rounded-sm border border-primary/25 [transform:translateZ(-120px)]" />
        </div>
        <div
          ref={heroTextRef}
          className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-16 will-change-transform [transform-style:preserve-3d]"
        >
          <div className="parallax" style={{ "--d": 18 } as CSSProperties}>
            <p
              className="hero-in text-sm uppercase tracking-[0.3em] text-primary"
              style={{ "--i": 0 } as CSSProperties}
            >
              Hyderabad · Telangana · Since 30+ years
            </p>
          </div>
          <div className="parallax" style={{ "--d": 34 } as CSSProperties}>
            <h1 className="hero-title mt-3 max-w-3xl font-display text-5xl leading-[1.05] md:text-7xl">
              <span className="hero-in block" style={{ "--i": 1 } as CSSProperties}>
                Building trust.
              </span>
              <span
                className="hero-in block text-gradient-bronze"
                style={{ "--i": 2 } as CSSProperties}
              >
                Delivering excellence.
              </span>
            </h1>
          </div>
          <div className="parallax" style={{ "--d": 14 } as CSSProperties}>
            <p
              className="hero-in mt-5 max-w-xl text-muted-foreground"
              style={{ "--i": 3 } as CSSProperties}
            >
              Complete construction and contracting for residential, commercial, industrial and
              government projects from ₹25 Lakhs to ₹1 Crore.
            </p>
            <div
              className="hero-in mt-7 flex flex-wrap gap-3"
              style={{ "--i": 4 } as CSSProperties}
            >
              {heroCtas.map(([id, l], i) => (
                <a
                  key={id}
                  href={`#${id}`}
                  onMouseMove={(e) => magnet(e, reduced)}
                  onMouseLeave={untilt}
                  className={`transition-transform duration-300 ease-out ${i === 2 ? "btn-shine rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground shadow-rim" : "rounded-md border border-border bg-card/50 px-5 py-3 backdrop-blur-md hover:border-primary"}`}
                >
                  {l} →
                </a>
              ))}
            </div>
          </div>
        </div>
        <a
          href="#services"
          aria-label="Scroll to services"
          className="scroll-cue absolute bottom-6 left-1/2 z-10 hidden h-10 w-6 -translate-x-1/2 rounded-full border border-primary/50 md:block"
        />
      </section>

      <Interlude
        p={0.13}
        n="02"
        title="Every home starts below ground."
        text="We mark the plot, dig to firm strata and pour reinforced footings and plinth beams before a single brick goes up."
        points={["Site survey", "RCC footings", "Plinth beams"]}
      />

      {/* ACT 2 — services */}
      <section
        id="services"
        data-depth
        className="scene-band relative z-10 mx-auto max-w-6xl scroll-mt-16 px-4 py-24 will-change-transform"
      >
        <p data-reveal className="reveal text-sm uppercase tracking-[0.3em] text-primary">
          02 · Services
        </p>
        <h2 data-reveal className="reveal mt-2 font-display text-4xl md:text-5xl">
          What we build
        </h2>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {services.map(([t, d], i) => (
            <div key={t} data-reveal className="reveal" style={{ "--i": i % 3 } as CSSProperties}>
              <article
                onMouseMove={(e) => tilt(e, reduced)}
                onMouseLeave={untilt}
                className="tilt-card glass group relative h-full rounded-xl p-7 shadow-depth"
              >
                <span className="glare" />
                <span className="layer-2 block font-display text-5xl text-primary/40 transition-colors group-hover:text-primary">
                  0{i + 1}
                </span>
                <h3 className="layer-3 mt-4 text-lg font-semibold">{t}</h3>
                <p className="layer-1 mt-1 text-sm text-muted-foreground">{d}</p>
                <span className="absolute inset-x-7 bottom-0 h-px origin-left scale-x-0 bg-gradient-bronze transition-transform duration-500 group-hover:scale-x-100" />
              </article>
            </div>
          ))}
        </div>
      </section>

      <Interlude
        p={0.32}
        n="03"
        title="Brick by brick, course by course."
        text="Quality bricks laid true to line and level, with RCC columns tying every wall into the frame."
        points={["Quality bricks", "Plumb & level checks", "Proper curing"]}
        align="right"
      />

      {/* 3D ribbon: continuous seamless marquee */}
      <div aria-hidden className="relative z-10 overflow-hidden py-8 [perspective:900px] md:py-12">
        <div className="ribbon-tilt border-y border-primary/40 bg-background/75 py-5 backdrop-blur-md md:py-6">
          <div className="marquee font-display text-2xl md:text-5xl">
            {[0, 1].map((g) => (
              <div key={g} className="marquee-group">
                {[...ribbon, ...ribbon].map((w, i) => (
                  <span key={i} className="marquee-item">
                    <span className={i % 2 ? "text-foreground" : "text-gradient-bronze"}>{w}</span>
                    <span className="text-primary text-[0.6em]">✦</span>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <Interlude
        p={0.54}
        n="04"
        title="A frame engineered to last."
        text="Columns, beams and slabs cast floor by floor, so the structure carries your home for generations."
        points={["RCC frame", "Slab casting", "Structural checks"]}
      />

      {/* ACT 3 — projects */}
      <section
        id="projects"
        data-depth
        className="scene-band relative z-10 mx-auto max-w-6xl scroll-mt-16 px-4 py-24 will-change-transform"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p data-reveal className="reveal text-sm uppercase tracking-[0.3em] text-primary">
              03 · Projects
            </p>
            <h2 data-reveal className="reveal mt-2 font-display text-4xl md:text-5xl">
              Featured work
            </h2>
          </div>
          <div role="tablist" data-reveal className="reveal flex flex-wrap gap-2">
            {(["All", "Residential", "Commercial", "Industrial", "Government"] as const).map(
              (c) => (
                <button
                  key={c}
                  role="tab"
                  aria-selected={filter === c}
                  onClick={() => setFilter(c)}
                  className={`rounded-full border px-4 py-1.5 text-sm backdrop-blur transition ${filter === c ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/40 text-muted-foreground hover:border-primary hover:text-foreground"}`}
                >
                  {c}
                </button>
              ),
            )}
          </div>
        </div>
        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((x, i) => (
            <div
              key={x.title}
              data-reveal
              className="reveal"
              style={{ "--i": i % 3 } as CSSProperties}
            >
              <button
                onClick={() => setOpen(x)}
                onMouseMove={(e) => tilt(e, reduced, 16)}
                onMouseLeave={untilt}
                className="tilt-card project-card group relative block aspect-[4/3] w-full rounded-xl text-left shadow-depth"
              >
                <div className="absolute inset-0 overflow-hidden rounded-xl">
                  <img
                    src={x.img}
                    alt={x.title}
                    width={1024}
                    height={768}
                    loading="lazy"
                    className="absolute inset-0 h-full w-full scale-110 object-cover transition-transform duration-700 group-hover:scale-100"
                  />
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
            </div>
          ))}
        </div>
      </section>

      <Interlude
        p={0.76}
        n="05"
        title="Finished in stone, timber and glass."
        text="Smooth plaster, natural stone cladding, warm timber accents and full-height glazing. The details that make a residence premium."
        points={["Stone cladding", "Timber accents", "Glazing"]}
        align="right"
      />

      {/* ACT 4 — why us */}
      <section
        id="why"
        data-depth
        className="scene-band relative z-10 mx-auto max-w-6xl scroll-mt-16 px-4 py-24 will-change-transform"
      >
        <p data-reveal className="reveal text-sm uppercase tracking-[0.3em] text-primary">
          04 · Why Vinod Constructions
        </p>
        <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-4">
          {[
            ["30+", "Years building"],
            ["Hyderabad", "& Telangana coverage"],
            ["₹25L–₹1Cr", "Project range"],
            ["Govt.", "Project experience"],
          ].map(([a, b], i) => (
            <div key={b} data-reveal className="reveal" style={{ "--i": i } as CSSProperties}>
              <div
                onMouseMove={(e) => tilt(e, reduced, 18)}
                onMouseLeave={untilt}
                className="tilt-card glass relative h-full rounded-xl p-5 shadow-depth"
              >
                <span className="glare" />
                <div className="layer-3 font-display text-2xl text-gradient-bronze md:text-3xl">
                  {a}
                </div>
                <div className="layer-1 mt-1 text-sm text-muted-foreground">{b}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {badges.map((b, i) => (
            <div key={b.t} data-reveal className="reveal" style={{ "--i": i } as CSSProperties}>
              <div
                onMouseMove={(e) => tilt(e, reduced, 10)}
                onMouseLeave={untilt}
                className="tilt-card glass trust-badge relative flex h-full items-center gap-5 rounded-xl p-5 shadow-depth"
              >
                <span className="glare" />
                <span className="layer-3 shrink-0 text-primary">
                  <BadgeIcon kind={b.icon} />
                </span>
                <div className="layer-1">
                  <div className="font-display text-xl">{b.t}</div>
                  <div className="mt-0.5 text-sm text-muted-foreground">{b.d}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ACT 5 — estimator */}
      <section
        id="estimate"
        data-depth
        className="scene-band relative z-10 mx-auto max-w-6xl scroll-mt-16 px-4 py-24 will-change-transform"
      >
        <p data-reveal className="reveal text-sm uppercase tracking-[0.3em] text-primary">
          05 · Plan your budget
        </p>
        <h2 data-reveal className="reveal mt-2 font-display text-4xl md:text-5xl">
          What will your project cost?
        </h2>
        <div data-reveal className="reveal mt-10">
          <Estimator reduced={reduced} />
        </div>
      </section>

      <Interlude
        p={0.87}
        n="06"
        title="Landscaped, lit and ready."
        text="Lawns, a pool deck, a paved drive and a compound wall, so the home is complete the day you move in."
        points={["Lawns & trees", "Pool deck", "Driveway"]}
      />

      <Interlude
        p={0.975}
        n="07"
        title="Lights on. Welcome home."
        text="A finished residence, handed over with every light, fitting and finish in place."
        points={["Final inspection", "Snag-free handover", "Keys to you"]}
        align="right"
      />

      {/* ACT 6 — contact / handover */}
      <section
        id="quote"
        data-depth
        className="scene-band relative z-10 mx-auto max-w-6xl scroll-mt-16 px-4 py-24 will-change-transform"
      >
        <p data-reveal className="reveal text-sm uppercase tracking-[0.3em] text-primary">
          07 · Handover
        </p>
        <h2 data-reveal className="reveal mt-2 font-display text-4xl md:text-6xl">
          Your keys, on time.
        </h2>
        <div data-reveal className="reveal mt-10">
          <div className="glass grid gap-6 rounded-2xl p-6 shadow-rim md:grid-cols-2 md:p-10">
            <div>
              <h2 className="font-display text-4xl">Start your project</h2>
              <p className="mt-2 text-muted-foreground">
                Quality materials, engineered structures and on-time handover. Tell us what you're
                planning and we'll reply with an estimate.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <a
                  href={WA}
                  target="_blank"
                  rel="noreferrer"
                  onMouseMove={(e) => magnet(e, reduced)}
                  onMouseLeave={untilt}
                  className="btn-shine rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground transition-transform duration-300 ease-out"
                >
                  WhatsApp us
                </a>
                <a
                  href={`tel:${PHONE}`}
                  onMouseMove={(e) => magnet(e, reduced)}
                  onMouseLeave={untilt}
                  className="rounded-md border border-border px-5 py-3 transition-transform duration-300 ease-out hover:border-primary"
                >
                  Call {PHONE_LABEL}
                </a>
              </div>
            </div>
            <form
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const msg = `Quote request\nName: ${f.get("name")}\nPhone: ${f.get("phone")}\nType: ${f.get("type")}\nDetails: ${f.get("details")}`;
                window.open(`${WA}?text=${encodeURIComponent(msg)}`, "_blank");
              }}
            >
              <input required name="name" placeholder="Your name" className="field" />
              <input
                required
                name="phone"
                type="tel"
                placeholder="Phone number"
                className="field"
              />
              <select name="type" className="field">
                {[
                  "Residential",
                  "Commercial",
                  "Industrial",
                  "Apartment",
                  "Government / Civil",
                  "Renovation",
                ].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
              <textarea
                name="details"
                rows={3}
                placeholder="Location, plot size, budget…"
                className="field"
              />
              <button className="btn-shine rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground transition hover:shadow-rim">
                Request a quote
              </button>
            </form>
          </div>
        </div>
      </section>

      <footer className="relative z-10 border-t border-border bg-background/70 pb-28 pt-6 text-center text-sm text-muted-foreground backdrop-blur md:pb-6">
        © {new Date().getFullYear()} Vinod Constructions · Hyderabad, Telangana
      </footer>

      {/* floating mobile contact dock */}
      <nav aria-label="Quick contact" className="mobile-dock fixed inset-x-4 z-40 md:hidden">
        <div className="glass flex gap-1.5 rounded-full p-1.5 shadow-rim">
          <a
            href={`tel:${PHONE}`}
            className="flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-3 text-sm font-semibold"
          >
            <PhoneIcon /> Call
          </a>
          <a
            href={WA}
            target="_blank"
            rel="noreferrer"
            className="btn-shine flex flex-1 items-center justify-center gap-2 rounded-full bg-gradient-bronze px-4 py-3 text-sm font-semibold text-primary-foreground"
          >
            <WhatsAppIcon /> WhatsApp
          </a>
        </div>
      </nav>

      {open && (
        <div
          role="dialog"
          aria-modal
          aria-label={open.title}
          onClick={() => setOpen(null)}
          className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-md [perspective:1200px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="modal-panel w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-rim"
          >
            <div className="relative aspect-video">
              <img src={open.img} alt={open.title} className="h-full w-full object-cover" />
              <div className="absolute inset-0 bg-overlay-text" />
              <button
                onClick={() => setOpen(null)}
                aria-label="Close"
                className="absolute right-3 top-3 rounded-full bg-background/80 px-3 py-1 text-sm"
              >
                ✕
              </button>
            </div>
            <div className="p-6">
              <span className="text-xs uppercase tracking-widest text-primary">{open.cat}</span>
              <h3 className="mt-1 font-display text-2xl">{open.title}</h3>
              <p className="mt-2 text-muted-foreground">{open.desc}</p>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                {[
                  ["Location", open.loc],
                  ["Scale", open.scale],
                  ["Value", open.value],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <a
                href="#quote"
                onClick={() => setOpen(null)}
                className="btn-shine mt-6 inline-block rounded-md bg-gradient-bronze px-5 py-2.5 font-semibold text-primary-foreground"
              >
                Enquire about a similar project
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
