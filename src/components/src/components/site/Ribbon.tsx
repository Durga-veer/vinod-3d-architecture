import { ribbon } from "@/config/site";

/** Tilted 3D band with a seamless, continuously scrolling marquee (two identical halves). */
export function Ribbon() {
  return (
    <div aria-hidden className="relative z-10 overflow-hidden py-8 [perspective:900px] md:py-12">
      <div className="ribbon-tilt border-y border-primary/40 bg-background/75 py-5 backdrop-blur-md md:py-6">
        <div className="marquee font-display text-2xl md:text-5xl">
          {[0, 1].map((g) => (
            <div key={g} className="marquee-group">
              {[...ribbon, ...ribbon].map((w, i) => (
                <span key={i} className="marquee-item">
                  <span className={i % 2 ? "text-foreground" : "text-gradient-bronze"}>{w}</span>
                  <span className="text-primary text-[0.6em]">✦</span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
