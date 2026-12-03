import { useEffect, useState } from "react";

/**
 * Brand intro over the homepage while the 3D scene's assets load. LuxuryScene reports
 * progress as window events ("lux:progress" {loaded, total}, then "lux:ready").
 * Never holds the page for more than ~4.5 s; a CSS fallback (`.intro` in styles.css) hides
 * it after 7 s even without JavaScript; skipped entirely for reduced motion.
 */
export function IntroLoader({ reduced }: { reduced: boolean }) {
  const [pct, setPct] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (reduced) return void setDone(true);
    let hideTimer = 0;
    const finish = () => {
      setPct(100);
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => setDone(true), 350);
    };
    const onProgress = (e: Event) => {
      const d = (e as CustomEvent<{ loaded: number; total: number }>).detail;
      if (d?.total) setPct((p) => Math.max(p, Math.round((100 * d.loaded) / d.total)));
    };
    window.addEventListener("lux:progress", onProgress);
    window.addEventListener("lux:ready", finish);
    const cap = window.setTimeout(finish, 4500);
    return () => {
      window.removeEventListener("lux:progress", onProgress);
      window.removeEventListener("lux:ready", finish);
      window.clearTimeout(cap);
      window.clearTimeout(hideTimer);
    };
  }, [reduced]);

  return (
    <div aria-hidden className={`intro${done ? " intro-done" : ""}`}>
      <p className="font-display text-3xl tracking-tight md:text-4xl">
        Vinod <span className="text-gradient-bronze">Constructions</span>
      </p>
      <p className="text-[11px] uppercase tracking-[0.35em] text-muted-foreground">
        Building trust · Hyderabad
      </p>
      <div className="intro-bar">
        <div style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
      <p className="text-xs tabular-nums text-primary">{pct}%</p>
    </div>
  );
}
