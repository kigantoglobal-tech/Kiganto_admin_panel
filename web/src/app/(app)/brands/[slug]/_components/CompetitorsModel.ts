import type { Words } from "../../_lib/insight-form";

/** Rules of the Competitors tab with no reads in them (P3-T10, docs/02 F23). */

export interface Counts {
  active_ads_meta: number | null;
  active_ads_google: number | null;
  main_formats: string[] | null;
  channels: string[] | null;
  posts_per_week: number | null;
  differentiators: string | null;
}

export interface WeekCounts extends Counts {
  /** The Monday of the week that is counted. */
  week: string;
  /** Null: nobody has filled anything in, as in the empty row of the Monday job. */
  updated_at: string | null;
  /** The week and updated_at together: a new week is new values too (Filled.tsx). */
  version: string;
}

export interface Snapshot extends Counts {
  captured_on: string;
  updated_at: string;
  by: string | null;
}

export const NOT_COUNTED: Counts = {
  active_ads_meta: null,
  active_ads_google: null,
  main_formats: null,
  channels: null,
  posts_per_week: null,
  differentiators: null,
};

export function countsVersion(week: string, updatedAt: string | null): string {
  return `${week} ${updatedAt ?? ""}`;
}

/** What the form of a week starts from. */
export function weekCounts(
  week: string,
  row: (Counts & { updated_at: string }) | null,
): WeekCounts {
  return {
    ...(row ?? NOT_COUNTED),
    week,
    updated_at: row?.updated_at ?? null,
    version: countsVersion(week, row?.updated_at ?? null),
  };
}

export const FORMATS = [
  "Reels",
  "Static",
  "Carousel",
  "Video",
  "UGC",
  "Search ads",
  "Shopping ads",
] as const;
export const CHANNELS = [
  "Instagram",
  "Facebook",
  "YouTube",
  "Google",
  "WhatsApp",
  "LinkedIn",
] as const;

export const RECOMMENDATION_STATUS = {
  open: "Open",
  accepted: "Accepted",
  done: "Done",
  rejected: "Rejected",
} as const;
export type RecommendationStatus = keyof typeof RECOMMENDATION_STATUS;
export const RECOMMENDATION_SOURCE = {
  competitor: "Competitors",
  performance: "Performance",
  client: "Client",
  other: "Other",
} as const;
export type RecommendationSource = keyof typeof RECOMMENDATION_SOURCE;

export function isClosed(status: RecommendationStatus): boolean {
  return status === "done" || status === "rejected";
}

/** Somebody filled something in. */
export function hasCounts(row: Counts | null | undefined): boolean {
  return Boolean(
    row &&
    (row.active_ads_meta !== null ||
      row.active_ads_google !== null ||
      row.posts_per_week !== null ||
      row.main_formats?.length ||
      row.channels?.length ||
      row.differentiators),
  );
}

/** A count, or that there is none. Never 0 for a missing one (G-10). */
export function countText(
  count: number | null | undefined,
  missing = "Not counted yet",
): string {
  return count === null || count === undefined
    ? missing
    : count.toLocaleString("en-IN");
}

export function listText(
  list: readonly string[] | null | undefined,
  missing = "Not noted",
): string {
  return list?.length ? list.map(known).join(", ") : missing;
}

/** "youtube" as the form writes it: YouTube. Other words stay as they were typed. */
const known = (word: string): string =>
  [...FORMATS, ...CHANNELS].find(
    (name) =>
      name.toLowerCase().replace(/s$/, "") ===
      word.trim().toLowerCase().replace(/s$/, ""),
  ) ?? word;

/** Its ads in the Meta Ad Library; without a page id, a search for its name. */
export function metaLibrary(competitor: {
  name: string;
  meta_page_id: string | null;
}): string {
  const query = new URLSearchParams({
    active_status: "active",
    ad_type: "all",
    country: "IN",
    ...(competitor.meta_page_id
      ? { view_all_page_id: competitor.meta_page_id }
      : { q: competitor.name, search_type: "keyword_unordered" }),
  });
  return `https://www.facebook.com/ads/library/?${query}`;
}

/** Its ads in the Google Ads Transparency Center; without an id, the center itself. */
export function googleLibrary(competitor: {
  google_advertiser_id: string | null;
}): string {
  const path = competitor.google_advertiser_id
    ? `advertiser/${encodeURIComponent(competitor.google_advertiser_id)}`
    : "";
  return `https://adstransparency.google.com/${path}?region=IN`;
}

/** The page id, also out of the address of its Ad Library page. */
export function metaPageId(text: string): string {
  return /[?&]view_all_page_id=(\d+)/.exec(text)?.[1] ?? text.trim();
}

/** The advertiser id, also out of the address of its Transparency Center page. */
export function googleAdvertiserId(text: string): string {
  return (
    /\/advertiser\/(AR\d+)/i.exec(text)?.[1] ?? text.trim()
  ).toUpperCase();
}

export const COMPETITOR_WORDS: Words = [
  [
    /competitors_name_once/,
    "This brand already has a competitor with this name.",
  ],
  [
    /This is archived/,
    "This competitor is archived. Bring it back before you change it.",
  ],
  [
    /Fill in at least one count/,
    "Fill in at least one count or note. Leave empty what you did not count.",
  ],
  [/cannot count this competitor/, "You cannot count this competitor's ads."],
];
