import { services } from "@/config/site";
import { tiltProps, vars } from "@/lib/motion";
import { SceneSection, SectionHeading } from "./section";

export function Services({ reduced }: { reduced: boolean }) {
  return (
    <SceneSection id="services">
      <SectionHeading kicker="02 · Services" title="What we build" />
      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {services.map(([t, d], i) => (
          <div key={t} data-reveal className="reveal" style={vars({ "--i": i % 3 })}>
            <article
              {...tiltProps(reduced)}
              className="tilt-card glass group relative h-full rounded-xl p-7 shadow-depth"
            >
              <span className="glare" />
              <span className="layer-2 block font-display text-5xl text-primary/40 transition-colors group-hover:text-primary">
                0{i + 1}
              </span>
              <h3 className="layer-3 mt-4 text-lg font-semibold">{t}</h3>
              <p className="layer-1 mt-1 text-sm text-muted-foreground">{d}</p>
              <span className="absolute inset-x-7 bottom-0 h-px origin-left scale-x-0 bg-gradient-bronze transition-transform duration-500 group-hover:scale-x-100" />
            </article>
          </div>
        ))}
      </div>
    </SceneSection>
  );
}
