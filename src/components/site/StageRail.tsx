import { useEffect, useState } from "react";
import { interludes } from "@/config/site";

const STAGES = [
  { id: "portal", n: "01", label: "One brick" },
  ...Object.values(interludes).map((s) => ({ id: `stage-${s.n}`, n: s.n, label: s.rail })),
];

/**
 * The build story's chapter rail: a numbered list fixed at the left edge (wide screens),
 * the current stage lit and its progress line filling as you scroll. Each number jumps to
 * its stage (same-page links glide via the smooth-scroll hook). It steps aside once the
 * contact form arrives.
 */
export function StageRail() {
  const [active, setActive] = useState(0);
  const [shown, setShown] = useState(true);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const mid = window.innerHeight / 2;
      let best = 0,
        bestD = Infinity;
      STAGES.forEach((s, i) => {
        const el = document.getElementById(s.id);
        if (!el) return;
        const r = el.getBoundingClientRect();
        // the last stage whose top has passed the middle of the screen
        const d = mid - r.top;
        if (d >= 0 && d < bestD) {
          bestD = d;
          best = i;
        }
      });
      setActive(best);
      const quote = document.getElementById("quote");
      const sky = document.getElementById("sky");
      setShown(
        // not over the opening sky, and out of the way once the contact form arrives
        (!sky || sky.getBoundingClientRect().bottom < window.innerHeight * 1.2) &&
          (!quote || quote.getBoundingClientRect().top > window.innerHeight * 0.9),
      );
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <nav
      aria-label="Build stages"
      className={`stage-rail fixed left-5 top-1/2 z-30 hidden -translate-y-1/2 transition-opacity duration-500 xl:block ${
        shown ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      <ol className="relative flex flex-col gap-3 pl-3">
        {/* the progress line: fills down to the current stage */}
        <span aria-hidden className="absolute left-0 top-1 bottom-1 w-px bg-foreground/15" />
        <span
          aria-hidden
          className="absolute left-0 top-1 w-px bg-primary transition-[height] duration-700 ease-out"
          style={{ height: `calc(${(active / (STAGES.length - 1)) * 100}% - 0.25rem)` }}
        />
        {STAGES.map((s, i) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              aria-current={i === active ? "step" : undefined}
              className="group flex items-center gap-3 py-0.5 text-[11px] tracking-[0.25em] tabular-nums"
            >
              <span
                className={`transition-colors duration-300 ${
                  i === active
                    ? "text-primary"
                    : "text-foreground/40 group-hover:text-foreground/80"
                }`}
              >
                {s.n}
              </span>
              {/* names appear on hover or focus only, so the rail never covers a caption */}
              <span className="-translate-x-1 whitespace-nowrap uppercase text-foreground/70 opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">
                {s.label}
              </span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
