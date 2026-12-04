import { useEffect, useRef, useState } from "react";

type Stat = readonly [value: number, label: string, suffix?: string];

type InterludeProps = {
  /** 3D story progress (0–1) pinned to the moment this section is centred on screen. */
  p: number;
  n: string;
  title: string;
  text: string;
  points: readonly string[];
  /** big figures for this stage of the villa, counted up as the caption arrives */
  stats?: readonly Stat[];
  align?: "left" | "right";
};

/** A number that counts up from zero the first time it scrolls into view. */
function CountUp({ value, suffix = "" }: { value: number; suffix?: string | undefined }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setShown(0);
    let raf = 0;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        io.disconnect();
        const t0 = performance.now(),
          dur = 1400;
        const tick = (now: number) => {
          const k = Math.min(1, (now - t0) / dur);
          setShown(Math.round(value * (1 - Math.pow(1 - k, 3))));
          if (k < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value]);
  return (
    <span ref={ref} className="tabular-nums">
      {shown.toLocaleString("en-IN")}
      {suffix}
    </span>
  );
}

/** Full-screen pause over the 3D scene that pins the construction story to a stage. */
export function Interlude({ p, n, title, text, points, stats, align = "left" }: InterludeProps) {
  return (
    <section
      id={`stage-${n}`}
      data-stage-p={p}
      aria-label={`Stage ${n}: ${title}`}
      className="relative z-10 flex min-h-[92svh] items-end pb-28 md:items-center md:pb-0"
    >
      <div
        className={`mx-auto flex w-full max-w-6xl px-4 ${align === "right" ? "md:justify-end" : ""}`}
      >
        <div data-reveal className="reveal interlude max-w-md">
          <p className="text-xs uppercase tracking-[0.35em] text-primary">Stage {n} / 08</p>
          <h2 className="mt-3 font-display text-3xl leading-tight md:text-6xl">{title}</h2>
          <p className="mt-3 text-sm text-foreground/85 md:text-base">{text}</p>
          {stats && (
            <dl className="mt-6 flex gap-8 border-t border-foreground/15 pt-4">
              {stats.map(([v, label, suffix]) => (
                <div key={label} className="flex flex-col-reverse">
                  <dt className="mt-1.5 text-[11px] uppercase tracking-[0.18em] text-foreground/60">
                    {label}
                  </dt>
                  <dd className="font-display text-3xl leading-none md:text-4xl">
                    <CountUp value={v} suffix={suffix} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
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
