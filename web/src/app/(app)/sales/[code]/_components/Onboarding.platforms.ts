import type { Tone } from "@/lib/enums";

/**
 * How Kiganto gets into a client's accounts: as a partner or a manager, with
 * its own logins. Never with a client's password (G-07), so no text here or
 * field on the page asks for one.
 */
export const PLATFORMS = {
  meta_business: {
    name: "Meta Business Manager",
    ask: "Ask the client to add Kiganto as a partner in their Business Manager.",
  },
  google_ads: {
    name: "Google Ads",
    ask: "Send a link request from Kiganto's manager account; the client accepts it.",
  },
  google_analytics: {
    name: "Google Analytics",
    ask: "Ask the client to give Kiganto's work account access to the property.",
  },
  search_console: {
    name: "Search Console",
    ask: "Ask the client to add Kiganto's work account as a user of the site.",
  },
  youtube: {
    name: "YouTube",
    ask: "Ask the client to invite Kiganto's work account as a manager of the channel.",
  },
  linkedin: {
    name: "LinkedIn",
    ask: "Ask the client to add Kiganto as an admin of their company page.",
  },
} as const;

export type Platform = keyof typeof PLATFORMS;
export const PLATFORM_CODES = Object.keys(PLATFORMS) as Platform[];

/** A platform this page does not know yet still shows its own name. */
export const platformName = (code: string): string =>
  PLATFORMS[code as Platform]?.name ?? code;

export const ACCESS_STEPS = {
  not_requested: { label: "Not requested", tone: "attention" },
  request_sent: { label: "Request sent", tone: "info" },
  connected: { label: "Connected", tone: "ok" },
  not_needed: { label: "Not needed", tone: "neutral" },
} as const satisfies Record<string, { label: string; tone: Tone }>;

export type AccessStatus = keyof typeof ACCESS_STEPS;
export const ACCESS_CODES = Object.keys(ACCESS_STEPS) as AccessStatus[];

export const accessStep = (status: string): { label: string; tone: Tone } =>
  ACCESS_STEPS[status as AccessStatus] ?? { label: status, tone: "neutral" };
