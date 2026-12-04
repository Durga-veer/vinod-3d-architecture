/**
 * Single source of truth for the public site's content and business constants.
 * When Lovable Cloud is connected these move to `site_content` / `rate_cards` tables
 * (see the ADV CONSTRUCT 360 roadmap); components should only ever read from here.
 */
import villa from "@/assets/proj-villa.jpg";
import commercial from "@/assets/proj-commercial.jpg";
import industrial from "@/assets/proj-industrial.jpg";
import government from "@/assets/proj-government.jpg";
import apartment from "@/assets/proj-apartment.jpg";

// TODO(client): placeholder Hyderabad number until the real one is confirmed.
export const PHONE = "+919849012345";
export const PHONE_LABEL = "+91 98490 12345";

/** HTML `pattern` for visitor phone inputs (browsers compile it with the `v` flag,
 *  so ( ) - are escaped inside the class). Mirrors the server-side check in leads.functions. */
export const PHONE_PATTERN = "[+0-9][0-9 \\(\\)\\-]{6,24}";

export const nav = [
  ["services", "Services"],
  ["projects", "Projects"],
  ["estimate", "Estimate"],
  ["quote", "Contact"],
] as const;

export const heroCtas = [
  ["services", "Services"],
  ["projects", "Projects"],
  ["quote", "Get a Quote"],
] as const;

export const services = [
  ["Residential Villas", "Independent homes and villas, from foundation to handover."],
  ["Commercial Complexes", "Offices, showrooms and mixed-use buildings."],
  ["Industrial Structures", "Warehouses, sheds and factory buildings."],
  ["Apartment Towers", "Multi-storey RCC residential construction."],
  ["Civil Engineering", "Roads, drainage, infrastructure and government works."],
  ["Renovations", "Reconstruction, extensions and structural repairs."],
] as const;

export const ribbon = [
  "Premium Villas",
  "Residences",
  "Commercial",
  "Industrial",
  "Government",
  "Apartments",
  "Renovation",
] as const;

export const stats = [
  ["30+", "Years building"],
  ["Hyderabad", "& Telangana coverage"],
  ["₹25L–₹1Cr", "Project range"],
  ["Govt.", "Project experience"],
] as const;

// TODO(client): confirm both claims before launch. They're shown as promises to visitors.
export const badges = [
  {
    t: "GHMC / HMDA compliant",
    d: "Plans and construction aligned with Hyderabad approval norms.",
    icon: "shield",
  },
  {
    t: "10-year structural warranty",
    d: "Written cover on the RCC structure after handover.",
    icon: "seal",
  },
] as const;

export type ProjectCategory = "Residential" | "Commercial" | "Industrial" | "Government";
export type Project = {
  title: string;
  cat: ProjectCategory;
  img: string;
  loc: string;
  scale: string;
  value: string;
  desc: string;
};
export const PROJECT_FILTERS = [
  "All",
  "Residential",
  "Commercial",
  "Industrial",
  "Government",
] as const;
export type ProjectFilter = (typeof PROJECT_FILTERS)[number];

export const projects: Project[] = [
  {
    title: "Jubilee Hills Villa",
    cat: "Residential",
    img: villa,
    loc: "Jubilee Hills, Hyderabad",
    scale: "G+2 · 6,200 sq ft",
    value: "₹85 Lakhs",
    desc: "Turnkey luxury villa with stone cladding, timber fins and full interior finishing.",
  },
  {
    title: "Gachibowli Business Centre",
    cat: "Commercial",
    img: commercial,
    loc: "Gachibowli, Hyderabad",
    scale: "G+4 · 24,000 sq ft",
    value: "₹1 Crore",
    desc: "Office block with glazed facade, basement parking and structural steel canopy.",
  },
  {
    title: "Patancheru Warehouse",
    cat: "Industrial",
    img: industrial,
    loc: "Patancheru, Sangareddy",
    scale: "32,000 sq ft PEB",
    value: "₹90 Lakhs",
    desc: "Pre-engineered steel warehouse with loading docks and heavy-duty flooring.",
  },
  {
    title: "District Administrative Block",
    cat: "Government",
    img: government,
    loc: "Telangana",
    scale: "G+3 · Public works",
    value: "Govt. tender",
    desc: "Civil and structural works for a public administrative building, delivered to spec.",
  },
  {
    title: "Kondapur Residency",
    cat: "Residential",
    img: apartment,
    loc: "Kondapur, Hyderabad",
    scale: "G+8 · 32 units",
    value: "₹1 Crore",
    desc: "Apartment tower structure with RCC frame, balconies and common amenities.",
  },
];

/** Options in the contact form's project-type select. */
export const QUOTE_FORM_TYPES = [
  "Residential",
  "Commercial",
  "Industrial",
  "Apartment",
  "Government / Civil",
  "Renovation",
] as const;

// TODO(client): placeholder ₹/sq ft rates and timelines until the client shares real ones.
export const RATES = {
  Villa: { lo: 2600, hi: 3400, base: 8, perK: 1.3 },
  Commercial: { lo: 2200, hi: 3000, base: 9, perK: 1.1 },
  Apartment: { lo: 2000, hi: 2700, base: 11, perK: 1.4 },
  Renovation: { lo: 1000, hi: 1700, base: 3, perK: 0.7 },
} as const;
export type RateKey = keyof typeof RATES;

/**
 * Finish levels on top of the owner's rates: Standard is the admin rate as is, the others
 * scale it and add finishing time. No brand names, so the website never promises a brand
 * the written quote doesn't. TODO(client): confirm the uplifts against real pricing.
 */
export const FINISHES = {
  Standard: { mult: 1, extraMonths: 0, blurb: "Quality materials, clean practical finishes" },
  Premium: { mult: 1.2, extraMonths: 1, blurb: "Upgraded flooring, fittings and doors" },
  Luxury: { mult: 1.5, extraMonths: 2, blurb: "Designer finishes and a custom elevation" },
} as const;
export type FinishKey = keyof typeof FINISHES;
export const MIN_BUDGET = 25e5;
export const AREA_MIN = 1000;
export const AREA_MAX = 6000;

/** Captions for the full-screen pauses that pin the 3D construction story. */
export const interludes = {
  // `p` pins each caption to a moment of the homepage 3D story (LuxuryScene): the build
  // runs 0–0.78 (footings, frame, walls, finishes, garden, lights), the interior walk-through 0.78–0.94, the laptop zoom into Contact 0.94–1
  foundation: {
    rail: "Foundation",
    stats: [
      [12, "Footings"],
      [12, "Column cages"],
    ],
    p: 0.05,
    n: "02",
    title: "Every home starts below ground.",
    text: "We mark the plot, dig to firm strata and pour reinforced footings and plinth beams before a single brick goes up.",
    points: ["Site survey", "RCC footings", "Plinth beams"],
  },
  structure: {
    rail: "Frame",
    stats: [
      [20, "Columns cast"],
      [2, "Slabs poured"],
      [1, "Tower crane"],
    ],
    p: 0.2,
    n: "03",
    title: "A frame engineered to last.",
    text: "Steel cages for every column, plywood shuttering, then propped and steel-fixed slabs poured floor by floor, so the structure carries your home for generations.",
    points: ["RCC frame", "Slab casting", "Structural checks"],
    align: "right",
  },
  brickwork: {
    rail: "Walls",
    stats: [
      [1022, "Bricks, course by course"],
      [2, "Floors of walls"],
    ],
    p: 0.36,
    n: "04",
    title: "Brick by brick, course by course.",
    text: "With the frame cast, the walls go in true to line and level: a fired-brick feature wall and AAC block masonry tied into every column.",
    points: ["Quality bricks", "Plumb & level checks", "Proper curing"],
  },
  finishing: {
    rail: "Finishes",
    p: 0.52,
    n: "05",
    title: "Finished in stone, timber and glass.",
    text: "Smooth plaster, natural stone cladding, warm timber accents and full-height glazing. The details that make a residence premium.",
    points: ["Stone cladding", "Timber accents", "Glazing"],
    align: "right",
  },
  landscaping: {
    rail: "Garden",
    p: 0.66,
    n: "06",
    title: "Landscaped, lit and ready.",
    text: "Lawns, a pool deck, a paved drive and a compound wall, so the home is complete the day you move in.",
    points: ["Lawns & trees", "Pool deck", "Driveway"],
  },
  handover: {
    rail: "Handover",
    stats: [
      [30, "Years building", "+"],
      [1, "Team, footings to keys"],
    ],
    p: 0.76,
    n: "07",
    title: "Lights on. Welcome home.",
    text: "A finished residence, handed over with every light, fitting and finish in place.",
    points: ["Final inspection", "Snag-free handover", "Keys to you"],
    align: "right",
  },
  inside: {
    rail: "Inside",
    p: 0.86,
    n: "08",
    title: "Step inside. Every finish, exactly as planned.",
    text: "Timber ceilings, oak floors, a floating stair and a quiet study. Interiors detailed and delivered by the same team that built the frame.",
    points: ["Timber & oak", "Floating stair", "Smart lighting"],
  },
} as const;
