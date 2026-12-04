import { useEffect, useRef } from "react";

/**
 * One rAF-throttled scroll listener for the whole page: header progress bar, hero
 * portal zoom/fade, and the depth tilt on every `[data-depth]` section.
 * Writes styles directly so scrolling never re-renders React.
 */
export function useScrollEffects(reduced: boolean) {
  const barRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const heroImgRef = useRef<HTMLImageElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const heroTextRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    const depth = Array.from(document.querySelectorAll<HTMLElement>("[data-depth]"));
    const run = () => {
      raf = 0;
      const vh = window.innerHeight,
        y = window.scrollY;
      const total = document.documentElement.scrollHeight - vh;
      if (barRef.current) barRef.current.style.transform = `scaleX(${total > 0 ? y / total : 0})`;
      // the opening sky: the wordmark fades as the descent begins; the header stays bare
      // (no bar, no name) while the sky covers the screen, so the name stands alone
      const sky = document.getElementById("sky");
      const skyEnd = sky ? sky.offsetTop + sky.offsetHeight - vh : 0;
      document.documentElement.toggleAttribute("data-at-sky", !!sky && y < skyEnd - vh * 0.2);
      if (sky) sky.style.setProperty("--sky", String(Math.min(1, y / (vh * 0.7))));
      // the hero's entrance plays when it arrives, not on page load (it sits below the sky)
      const hero = heroRef.current;
      if (
        hero &&
        !hero.classList.contains("in-view") &&
        hero.getBoundingClientRect().top < vh * 0.75
      )
        hero.classList.add("in-view");
      if (reduced) return;
      const h = hero?.offsetHeight ?? 1;
      const p = Math.min(1, Math.max(0, (y - (hero?.offsetTop ?? 0)) / h));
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
      document.documentElement.removeAttribute("data-at-sky");
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, [reduced]);

  return { barRef, hero: { heroRef, heroImgRef, frameRef, heroTextRef } };
}

export type HeroRefs = ReturnType<typeof useScrollEffects>["hero"];

/**
 * Elements marked `data-reveal` fly in from depth as they enter the viewport.
 * Pass `key` when a component swaps its children (e.g. a filter) so new nodes are observed.
 */
export function useReveal(reduced: boolean, key?: unknown) {
  useEffect(() => {
    // `.reveal` only hides content once this class is set, so without JS (or if hydration
    // fails) every section stays visible instead of stuck at opacity 0.
    document.documentElement.classList.add("reveal-ready");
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
  }, [reduced, key]);
}

/** Cursor spotlight position plus `--mx/--my` vars for the hero parallax (fine pointers only). */
export function useCursorFx(reduced: boolean) {
  const glowRef = useRef<HTMLDivElement>(null);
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
  return glowRef;
}
