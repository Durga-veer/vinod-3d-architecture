import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";

/** Typed helper for CSS custom properties in `style`. */
export const vars = (o: Record<string, string | number>) => o as CSSProperties;

export function useReducedMotion() {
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

/** Eases a displayed number toward its target so estimates count rather than jump. */
export function useTween(value: number, off: boolean) {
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

/** Cursor-tracked 3D tilt with a moving glare; children with `.layer-*` pop out in Z. */
export function tilt(e: MouseEvent<HTMLElement>, off: boolean, max = 12) {
  if (off) return;
  const el = e.currentTarget,
    b = el.getBoundingClientRect();
  const x = (e.clientX - b.left) / b.width,
    y = (e.clientY - b.top) / b.height;
  el.style.transform = `perspective(1000px) rotateY(${(x - 0.5) * max}deg) rotateX(${(0.5 - y) * max}deg) translateZ(14px)`;
  el.style.setProperty("--gx", `${x * 100}%`);
  el.style.setProperty("--gy", `${y * 100}%`);
}

export const untilt = (e: MouseEvent<HTMLElement>) => {
  e.currentTarget.style.transform = "";
};

/** Buttons drift toward the cursor. */
export function magnet(e: MouseEvent<HTMLElement>, off: boolean) {
  if (off) return;
  const el = e.currentTarget,
    b = el.getBoundingClientRect();
  const x = e.clientX - b.left - b.width / 2,
    y = e.clientY - b.top - b.height / 2;
  el.style.transform = `translate3d(${x * 0.25}px, ${y * 0.35}px, 0)`;
}

/** Spread onto an element for cursor tilt. */
export const tiltProps = (reduced: boolean, max?: number) => ({
  onMouseMove: (e: MouseEvent<HTMLElement>) => tilt(e, reduced, max),
  onMouseLeave: untilt,
});

/** Spread onto a button or link for the magnetic hover. */
export const magnetProps = (reduced: boolean) => ({
  onMouseMove: (e: MouseEvent<HTMLElement>) => magnet(e, reduced),
  onMouseLeave: untilt,
});
