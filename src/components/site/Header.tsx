import { Link } from "@tanstack/react-router";
import { useEffect, useState, type RefObject } from "react";
import { nav } from "@/config/site";
import { supabase } from "@/integrations/supabase/client";
import { magnetProps } from "@/lib/motion";
import { useSiteData } from "./SiteDataContext";

export function Header({
  barRef,
  reduced,
}: {
  barRef: RefObject<HTMLDivElement | null>;
  reduced: boolean;
}) {
  const site = useSiteData();
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSignedIn(Boolean(data.session));
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session));
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-border bg-background/60 backdrop-blur-xl">
      <div
        ref={barRef}
        className="absolute inset-x-0 bottom-0 h-px origin-left scale-x-0 bg-gradient-bronze"
      />
      <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <a
          href="#portal"
          className="whitespace-nowrap font-display text-base tracking-wide sm:text-lg"
        >
          Vinod <span className="text-primary">Constructions</span>
        </a>
        <ul className="hidden gap-6 text-sm text-muted-foreground md:flex">
          {nav.map(([id, l]) => (
            <li key={id}>
              <a className="nav-link hover:text-foreground" href={`#${id}`}>
                {l}
              </a>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <Link
            to={signedIn ? "/portal" : "/auth"}
            className="whitespace-nowrap rounded-md border border-border px-2.5 py-2 text-sm font-medium text-foreground transition hover:border-primary sm:px-3"
          >
            {signedIn ? "Portal" : "Sign in"}
          </Link>
          <a
            href={`tel:${site.phone}`}
            {...magnetProps(reduced)}
            className="btn-shine whitespace-nowrap rounded-md bg-gradient-bronze px-3 py-2 text-sm sm:px-4 font-semibold text-primary-foreground transition-transform duration-300 ease-out"
          >
            Call now
          </a>
        </div>
      </nav>
    </header>
  );
}
