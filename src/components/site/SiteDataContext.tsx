import { createContext, useContext, type ReactNode } from "react";
import { DEFAULT_SITE_DATA, type SiteData } from "@/lib/site-data";
import { waLink } from "@/lib/whatsapp";

const SiteDataContext = createContext<SiteData>(DEFAULT_SITE_DATA);

/** Owner-editable content (phone, rates, portfolio, badge switches) loaded from the DB. */
export function SiteDataProvider({ value, children }: { value: SiteData; children: ReactNode }) {
  return <SiteDataContext.Provider value={value}>{children}</SiteDataContext.Provider>;
}

export function useSiteData() {
  const data = useContext(SiteDataContext);
  return {
    ...data,
    /** WhatsApp link to the business number currently set in /admin. */
    wa: (text?: string) => waLink(text, data.phone),
  };
}
