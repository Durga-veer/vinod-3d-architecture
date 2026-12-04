/**
 * The opening: only the name, centred over the night clouds. The section is tall so the
 * scroll through it drives the 3D descent from the clouds into the city (LuxuryScene reads
 * its position); the wordmark stays pinned while it fades away (`--sky`, set by
 * useScrollEffects). Without WebGL it is the name over a dark sky, then the photo hero.
 */
export function SkyIntro() {
  return (
    <section
      id="sky"
      aria-label="Vinod Constructions"
      className="sky-intro relative z-10 h-[300svh]"
    >
      <div className="sticky top-0 flex h-[100svh] flex-col items-center justify-center px-4 text-center">
        <p className="sky-mark font-display text-5xl leading-none tracking-tight sm:text-7xl md:text-8xl">
          Vinod <span className="text-gradient-bronze">Constructions</span>
        </p>
        <p className="sky-mark mt-5 whitespace-nowrap text-[10px] uppercase tracking-[0.22em] sm:text-[11px] sm:tracking-[0.45em] text-foreground/70">
          Hyderabad · Telangana · 30+ years
        </p>
        <a
          href="#portal"
          aria-label="Scroll down"
          className="sky-mark scroll-cue absolute bottom-10 left-1/2 h-10 w-6 -translate-x-1/2 rounded-full border border-primary/50"
        />
      </div>
    </section>
  );
}
