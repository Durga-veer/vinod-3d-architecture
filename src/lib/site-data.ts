/**
 * Shape of the owner-editable site content, with the values in `config/site.ts` as the
 * fallback whenever the database is unreachable or a table is still empty.
 */
import {
  PHONE,
  PHONE_LABEL,
  projects as defaultProjects,
  RATES,
  type Project,
  type RateKey,
} from "@/config/site";

export type RateCard = { lo: number; hi: number; base: number; perK: number };
export type RateTable = Record<RateKey, RateCard>;

export type SiteData = {
  phone: string;
  phoneLabel: string;
  showGhmcBadge: boolean;
  showWarrantyBadge: boolean;
  rates: RateTable;
  projects: Project[];
};

export const DEFAULT_SITE_DATA: SiteData = {
  phone: PHONE,
  phoneLabel: PHONE_LABEL,
  // claims stay hidden until the owner confirms them and switches them on in /admin
  showGhmcBadge: false,
  showWarrantyBadge: false,
  rates: { ...RATES },
  projects: defaultProjects,
};

export const RATE_KEYS = Object.keys(RATES) as RateKey[];
export const isRateKey = (v: string): v is RateKey => (RATE_KEYS as string[]).includes(v);
