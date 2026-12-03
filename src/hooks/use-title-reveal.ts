import { useEffect } from "react";

/**
 * Stage titles (`.interlude h2`) rise in line by line, each line sliding up from behind a
 * mask as it scrolls into view (GSAP SplitText + ScrollTrigger). GSAP loads lazily on the
 * client; `autoSplit` re-splits on resize and font load so lines stay correct. Off for
 * reduced motion, and fully reverted on unmount.
 */
export function useTitleReveal(reduced: boolean) {
  useEffect(() => {
    if (reduced) return;
    let ctx: { revert: () => void } | null = null;
    let cancelled = false;

    void Promise.all([import("gsap"), import("gsap/ScrollTrigger"), import("gsap/SplitText")])
      .then(([{ gsap }, { ScrollTrigger }, { SplitText }]) => {
        if (cancelled) return;
        gsap.registerPlugin(ScrollTrigger, SplitText);
        ctx = gsap.context(() => {
          document.querySelectorAll<HTMLElement>(".interlude h2").forEach((el) => {
            SplitText.create(el, {
              type: "lines",
              mask: "lines",
              autoSplit: true,
              onSplit: (self) =>
                gsap.from(self.lines, {
                  yPercent: 110,
                  duration: 1.1,
                  ease: "expo.out",
                  stagger: 0.09,
                  scrollTrigger: { trigger: el, start: "top 88%", once: true },
                }),
            });
          });
        });
      })
      .catch(() => {}); // without GSAP the titles simply show as normal text
    return () => {
      cancelled = true;
      ctx?.revert();
    };
  }, [reduced]);
}
