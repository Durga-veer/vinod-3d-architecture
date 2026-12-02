import { useEffect } from "react";
import type Lenis from "lenis";

/**
 * Lenis smooth scrolling for the page. It drives the real window scroll, so every
 * `window.scrollY` reader (scroll effects, the 3D villa story) keeps working and simply
 * receives eased values. Off for reduced motion; nested scrollers (assistant chat,
 * menus, dialogs) scroll natively; paused while a modal locks the page.
 */
export function useSmoothScroll(reduced: boolean) {
  useEffect(() => {
    if (reduced) return;
    let lenis: Lenis | null = null;
    let lockObserver: MutationObserver | null = null;
    let raf = 0;
    let cancelled = false;
    const root = document.documentElement;
    const prevBehavior = root.style.scrollBehavior;

    // Pause while the page is locked: Radix (react-remove-scroll) marks
    // <body data-scroll-locked>; the project lightbox sets body overflow hidden.
    const syncLock = () => {
      if (!lenis) return;
      const b = document.body;
      if (b.hasAttribute("data-scroll-locked") || b.style.overflow === "hidden") lenis.stop();
      else lenis.start();
    };

    void import("lenis").then(({ default: LenisCtor }) => {
      if (cancelled) return;
      // CSS `scroll-behavior: smooth` would fight Lenis' own easing
      root.style.scrollBehavior = "auto";
      lenis = new LenisCtor({
        autoRaf: true,
        lerp: 0.09,
        // Lenis' own `anchors` option doesn't cancel the native jump (page flashes to the
        // section, then glides from the old spot), so same-page links are handled below.
        allowNestedScroll: true,
        stopInertiaOnNavigate: true,
        prevent: (node) =>
          !!node.closest("[data-lenis-prevent],[role='dialog'],[role='menu'],[role='listbox']"),
      });
      lockObserver = new MutationObserver(syncLock);
      lockObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ["data-scroll-locked", "style"],
      });
      syncLock();
    });

    // Same-page `#section` links glide instead of jumping. Bubble phase on document, so a
    // component's own handler (which may preventDefault) runs first.
    const onClick = (e: MouseEvent) => {
      if (!lenis || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href^='#']");
      const hash = a?.getAttribute("href") ?? "";
      if (!a || a.hasAttribute("download") || hash.length < 2) return;
      let target: HTMLElement | null = null;
      try {
        target = document.getElementById(decodeURIComponent(hash.slice(1)));
      } catch {
        return;
      }
      if (!target) return;
      e.preventDefault();
      if (location.hash !== hash) history.pushState(null, "", hash);
      const el = target;
      // Next frame: a link inside a closing modal (lightbox "Enquire") fires before the
      // page lock clears, and Lenis' start() would cancel a scroll begun while stopped.
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        syncLock();
        lenis?.scrollTo(el, {
          // keyboard users land where the link points (skip link → #main)
          onComplete: () => el.hasAttribute("tabindex") && el.focus({ preventScroll: true }),
        });
      });
    };
    document.addEventListener("click", onClick);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      document.removeEventListener("click", onClick);
      lockObserver?.disconnect();
      lenis?.destroy();
      root.style.scrollBehavior = prevBehavior;
    };
  }, [reduced]);
}
