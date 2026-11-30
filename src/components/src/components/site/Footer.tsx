import { PHONE } from "@/config/site";
import { waLink } from "@/lib/whatsapp";
import { PhoneIcon, WhatsAppIcon } from "./icons";

export function Footer() {
  return (
    <footer className="relative z-10 border-t border-border bg-background/70 pb-28 pt-6 text-center text-sm text-muted-foreground backdrop-blur md:pb-6">
      © {new Date().getFullYear()} Vinod Constructions · Hyderabad, Telangana
    </footer>
  );
}

/** Floating Call / WhatsApp pill, phones only. */
export function MobileDock() {
  return (
    <nav aria-label="Quick contact" className="mobile-dock fixed inset-x-4 z-40 md:hidden">
      <div className="glass flex gap-1.5 rounded-full p-1.5 shadow-rim">
        <a
          href={`tel:${PHONE}`}
          className="flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-3 text-sm font-semibold"
        >
          <PhoneIcon /> Call
        </a>
        <a
          href={waLink()}
          target="_blank"
          rel="noreferrer"
          className="btn-shine flex flex-1 items-center justify-center gap-2 rounded-full bg-gradient-bronze px-4 py-3 text-sm font-semibold text-primary-foreground"
        >
          <WhatsAppIcon /> WhatsApp
        </a>
      </div>
    </nav>
  );
}
