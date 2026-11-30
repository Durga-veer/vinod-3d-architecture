import type { RefObject } from "react";
import { nav, PHONE } from "@/config/site";
import { magnetProps } from "@/lib/motion";

export function Header({
  barRef,
  reduced,
}: {
  barRef: RefObject<HTMLDivElement | null>;
  reduced: boolean;
}) {
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-border bg-background/60 backdrop-blur-xl">
      <div
        ref={barRef}
        className="absolute inset-x-0 bottom-0 h-px origin-left scale-x-0 bg-gradient-bronze"
      />
      <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <a href="#portal" className="font-display text-lg tracking-wide">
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
        <a
          href={`tel:${PHONE}`}
          {...magnetProps(reduced)}
          className="btn-shine rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground transition-transform duration-300 ease-out"
        >
          Call now
        </a>
      </nav>
    </header>
  );
}
