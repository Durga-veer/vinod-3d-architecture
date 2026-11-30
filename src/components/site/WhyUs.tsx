import { badges, stats } from "@/config/site";
import { tiltProps, vars } from "@/lib/motion";
import { BadgeIcon } from "./icons";
import { SceneSection, SectionHeading } from "./section";
import { useSiteData } from "./SiteDataContext";

export function WhyUs({ reduced }: { reduced: boolean }) {
  const site = useSiteData();
  // each claim shows only once the owner has confirmed it and switched it on in /admin
  const shownBadges = badges.filter((b) =>
    b.icon === "shield" ? site.showGhmcBadge : site.showWarrantyBadge,
  );
  return (
    <SceneSection id="why">
      <SectionHeading kicker="04 · Why Vinod Constructions" />
      <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-4">
        {stats.map(([a, b], i) => (
          <div key={b} data-reveal className="reveal" style={vars({ "--i": i })}>
            <div
              {...tiltProps(reduced, 18)}
              className="tilt-card glass relative h-full rounded-xl p-5 shadow-depth"
            >
              <span className="glare" />
              <div className="layer-3 font-display text-2xl text-gradient-bronze md:text-3xl">
                {a}
              </div>
              <div className="layer-1 mt-1 text-sm text-muted-foreground">{b}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {shownBadges.map((b, i) => (
          <div key={b.t} data-reveal className="reveal" style={vars({ "--i": i })}>
            <div
              {...tiltProps(reduced, 10)}
              className="tilt-card glass trust-badge relative flex h-full items-center gap-5 rounded-xl p-5 shadow-depth"
            >
              <span className="glare" />
              <span className="layer-3 shrink-0 text-primary">
                <BadgeIcon kind={b.icon} />
              </span>
              <div className="layer-1">
                <div className="font-display text-xl">{b.t}</div>
                <div className="mt-0.5 text-sm text-muted-foreground">{b.d}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </SceneSection>
  );
}
