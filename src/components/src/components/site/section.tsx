import type { ReactNode } from "react";

/**
 * Content section that darkens the 3D scene behind it and tilts in depth while scrolling.
 * No `will-change`: these are full-height layers, and pinning them all on the GPU costs
 * far more memory (especially on phones) than letting the browser promote them on demand.
 */
export function SceneSection({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section
      id={id}
      data-depth
      className="scene-band relative z-10 mx-auto max-w-6xl scroll-mt-16 px-4 py-24"
    >
      {children}
    </section>
  );
}

/** "02 · Services" kicker plus an optional section title, both revealed on scroll. */
export function SectionHeading({
  kicker,
  title,
  size = "md",
}: {
  kicker: string;
  title?: string;
  size?: "md" | "lg";
}) {
  return (
    <>
      <p data-reveal className="reveal text-sm uppercase tracking-[0.3em] text-primary">
        {kicker}
      </p>
      {title && (
        <h2
          data-reveal
          className={`reveal mt-2 font-display text-4xl ${size === "lg" ? "md:text-6xl" : "md:text-5xl"}`}
        >
          {title}
        </h2>
      )}
    </>
  );
}
