import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { Contact } from "@/components/site/Contact";
import { EstimateSection } from "@/components/site/Estimator";
import { Footer, MobileDock } from "@/components/site/Footer";
import { SiteAssistant } from "@/components/site/SiteAssistant";
import { Header } from "@/components/site/Header";
import { Hero } from "@/components/site/Hero";
import { SkyIntro } from "@/components/site/SkyIntro";
import { Interlude } from "@/components/site/Interlude";
import { IntroLoader } from "@/components/site/IntroLoader";
import { SoundToggle } from "@/components/site/SoundToggle";
import { StageRail } from "@/components/site/StageRail";
import { Projects } from "@/components/site/Projects";
import { Ribbon } from "@/components/site/Ribbon";
import { Services } from "@/components/site/Services";
import { SiteDataProvider } from "@/components/site/SiteDataContext";
import { getPublicSiteData } from "@/lib/site-data.functions";
import { WhyUs } from "@/components/site/WhyUs";
import { interludes, PHONE, services } from "@/config/site";
import { useCursorFx, useReveal, useScrollEffects } from "@/hooks/use-scroll-effects";
import { useSmoothScroll } from "@/hooks/use-smooth-scroll";
import { useTitleReveal } from "@/hooks/use-title-reveal";
import "lenis/dist/lenis.css";
import { useReducedMotion } from "@/lib/motion";
import { track } from "@/lib/track";

// the 3D story: one brick to a lit villa on a city lakefront, built the way a site really
// works (footings, frame, walls, finishes), then inside to the laptop and Contact
// (the build-stage Scene3D lives on in the client portal)
const LuxuryScene = lazy(() => import("@/components/LuxuryScene"));

const localBusiness = (telephone: string) => ({
  "@context": "https://schema.org",
  "@type": "GeneralContractor",
  name: "Vinod Constructions",
  description:
    "Residential, commercial, industrial and government construction across Hyderabad and Telangana for 30+ years.",
  telephone,
  priceRange: "₹25 Lakhs – ₹1 Crore",
  address: {
    "@type": "PostalAddress",
    addressLocality: "Hyderabad",
    addressRegion: "Telangana",
    addressCountry: "IN",
  },
  areaServed: [
    { "@type": "City", name: "Hyderabad" },
    { "@type": "State", name: "Telangana" },
  ],
  knowsAbout: services.map(([t]) => t),
});

export const Route = createFileRoute("/")({
  // owner-editable phone, rates, portfolio and badge switches (falls back to built-ins)
  loader: () => getPublicSiteData(),
  head: ({ loaderData }) => ({
    meta: [
      { title: "Vinod Constructions | Builders in Hyderabad, Telangana" },
      {
        name: "description",
        content:
          "30+ years building residential, commercial, industrial and government projects across Hyderabad & Telangana. ₹25 Lakhs – ₹1 Crore.",
      },
      { property: "og:title", content: "Vinod Constructions | Builders in Hyderabad" },
      {
        property: "og:description",
        content:
          "Residential, commercial, industrial and government construction across Telangana for 30+ years.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#12161a" },
    ],
    // LocalBusiness structured data for Google's local results, with the phone set in /admin.
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify(localBusiness(loaderData?.phone ?? PHONE)),
      },
    ],
  }),
  component: Index,
});

function Index() {
  const siteData = Route.useLoaderData();
  return (
    <SiteDataProvider value={siteData}>
      <HomePage />
    </SiteDataProvider>
  );
}

function HomePage() {
  const reduced = useReducedMotion();
  const { barRef, hero } = useScrollEffects(reduced);
  const glowRef = useCursorFx(reduced);
  const [mounted, setMounted] = useState(false);
  useReveal(reduced);
  useSmoothScroll(reduced);
  useTitleReveal(reduced);
  useEffect(() => setMounted(true), []);
  // anonymous analytics: one page view, plus WhatsApp / call taps anywhere on the page
  useEffect(() => {
    track("page_view");
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      const href = a?.getAttribute("href") ?? "";
      if (href.startsWith("https://wa.me/")) track("whatsapp_click");
      else if (href.startsWith("tel:")) track("call_click");
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);

  return (
    <div className="relative overflow-x-clip bg-background text-foreground">
      <IntroLoader reduced={reduced} />
      {mounted && (
        <Suspense fallback={null}>
          <LuxuryScene reduced={reduced} />
        </Suspense>
      )}
      <div
        ref={glowRef}
        aria-hidden
        className="cursor-glow pointer-events-none fixed left-0 top-0 z-[1] hidden h-[600px] w-[600px] rounded-full md:block"
      />

      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Header barRef={barRef} reduced={reduced} />
      <StageRail />
      <main id="main" tabIndex={-1} className="outline-none">
        <SkyIntro />
        <Hero refs={hero} reduced={reduced} />
        <Interlude {...interludes.foundation} />
        <Services reduced={reduced} />
        <Interlude {...interludes.structure} />
        <Ribbon />
        <Interlude {...interludes.brickwork} />
        <Projects reduced={reduced} />
        <Interlude {...interludes.finishing} />
        <WhyUs reduced={reduced} />
        <EstimateSection reduced={reduced} />
        <Interlude {...interludes.landscaping} />
        <Interlude {...interludes.handover} />
        <Interlude {...interludes.inside} />
        {/* scroll room for the 3D walk to the study desk and the zoom into the laptop,
            which hands over to the contact form as it enters */}
        <div aria-hidden className="h-[130svh]" />
        <Contact reduced={reduced} />
      </main>
      <Footer />
      <MobileDock />
      <SoundToggle />
      <SiteAssistant />
    </div>
  );
}
