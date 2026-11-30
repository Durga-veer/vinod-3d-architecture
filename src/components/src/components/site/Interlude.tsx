type InterludeProps = {
  /** 3D story progress (0–1) pinned to the moment this section is centred on screen. */
  p: number;
  n: string;
  title: string;
  text: string;
  points: readonly string[];
  align?: "left" | "right";
};

/** Full-screen pause over the 3D scene that pins the construction story to a stage. */
export function Interlude({ p, n, title, text, points, align = "left" }: InterludeProps) {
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
