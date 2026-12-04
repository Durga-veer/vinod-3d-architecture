import heroImg from "@/assets/hero-portal.jpg";
import { heroCtas } from "@/config/site";
import type { HeroRefs } from "@/hooks/use-scroll-effects";
import { magnetProps, vars } from "@/lib/motion";

export function Hero({ refs, reduced }: { refs: HeroRefs; reduced: boolean }) {
  return (
    <section
      id="portal"
      ref={refs.heroRef}
      className="relative z-10 flex min-h-[100svh] items-end overflow-hidden pt-16 [perspective:1200px]"
    >
      <img
        ref={refs.heroImgRef}
        src={heroImg}
        alt="Architectural portal opening onto a modern villa at dusk"
        width={1920}
        height={1088}
        fetchPriority="high"
        className="hero-img absolute inset-0 h-full w-full object-cover will-change-transform"
      />
      <div className="absolute inset-0 bg-overlay-text" />
      <div
        ref={refs.frameRef}
        aria-hidden
        className="absolute inset-[12%_18%_14%] will-change-transform [transform-style:preserve-3d]"
      >
        <div className="portal-frame absolute inset-0 rounded-sm border border-primary/60 shadow-rim" />
        <div className="portal-frame absolute inset-[6%] rounded-sm border border-primary/25 [transform:translateZ(-120px)]" />
      </div>
      <div
        ref={refs.heroTextRef}
        className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-36 will-change-transform md:pb-16 [transform-style:preserve-3d]"
      >
        <div className="parallax" style={vars({ "--d": 18 })}>
          <p
            className="hero-in whitespace-nowrap text-xs uppercase tracking-[0.2em] text-primary sm:text-sm sm:tracking-[0.3em]"
            style={vars({ "--i": 0 })}
          >
            Hyderabad · Telangana · 30+ years
          </p>
        </div>
        <div className="parallax" style={vars({ "--d": 34 })}>
          <h1 className="hero-title mt-3 max-w-3xl font-display text-5xl leading-[1.05] md:text-7xl">
            <span className="hero-in block" style={vars({ "--i": 1 })}>
              Building trust.
            </span>
            <span className="hero-in block text-gradient-bronze" style={vars({ "--i": 2 })}>
              Delivering excellence.
            </span>
          </h1>
        </div>
        <div className="parallax" style={vars({ "--d": 14 })}>
          <p className="hero-in mt-5 max-w-xl text-muted-foreground" style={vars({ "--i": 3 })}>
            Complete construction and contracting for residential, commercial, industrial and
            government projects from ₹25 Lakhs to ₹1 Crore.
          </p>
          <div className="hero-in mt-7 flex flex-wrap gap-3" style={vars({ "--i": 4 })}>
            {heroCtas.map(([id, l], i) => (
              <a
                key={id}
                href={`#${id}`}
                {...magnetProps(reduced)}
                className={`transition-transform duration-300 ease-out ${i === heroCtas.length - 1 ? "btn-shine rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground shadow-rim" : "rounded-md border border-border bg-card/50 px-5 py-3 backdrop-blur-md hover:border-primary"}`}
              >
                {l} →
              </a>
            ))}
          </div>
        </div>
      </div>
      <a
        href="#services"
        aria-label="Scroll to services"
        className="scroll-cue absolute bottom-6 left-1/2 z-10 hidden h-10 w-6 -translate-x-1/2 rounded-full border border-primary/50 md:block"
      />
    </section>
  );
}
