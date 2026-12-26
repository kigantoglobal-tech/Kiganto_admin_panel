// A made-up Google Ads API (G-12, G-13). Written by hand from Google's v26 reference, not recorded: no Google Ads
// account is connected yet. The first real connection has to confirm the shapes (docs/08). Every name, id and number
// is fictional.
import type { FetchLike } from "../_shared/http.ts";

export const ACCESS_TOKEN = "Fixture-Access-Token-Not-A-Credential-0003";
/** A person's sign-in, as it would be in Vault. */
export const KEY = {
  client_id: "fixture-client-0003",
  client_secret: "Fixture-Client-Secret-Not-A-Credential",
  refresh_token: "Fixture-Refresh-Token-Not-A-Credential",
};
export const MANAGER = "900-000-0001";
export const ACCOUNT = {
  rupee: { id: "ad000000-0000-4000-8000-000000000011", externalId: "9000000011", isNew: false },
  dollar: { id: "ad000000-0000-4000-8000-000000000012", externalId: "9000000012", isNew: false },
  closed: { id: "ad000000-0000-4000-8000-000000000013", externalId: "9000000013", isNew: false },
};

type Json = Record<string, unknown>;
const campaign = (n: number, advertisingChannelType: string): Json => ({
  resourceName: `customers/9000000011/campaigns/7000${n}`,
  id: `7000${n}`,
  name: `Campaign ${n}`,
  advertisingChannelType,
});
/** int64 as text, doubles as numbers, as Google's JSON has them. */
const day = (date: string, costMicros: string, impressions: string, clicks: string, conversions: number, more: Json = {}, c?: Json): Json => ({
  ...(c ? { campaign: c } : { customer: { resourceName: "customers/9000000011" } }),
  metrics: { costMicros, impressions, clicks, conversions, ...more },
  segments: { date },
});
const converted = (date: string, c: Json, conversionActionCategory: string, conversions: number, conversionsValue: number): Json => ({
  campaign: { resourceName: c.resourceName, id: c.id },
  metrics: { conversions, conversionsValue },
  segments: { date, conversionActionCategory },
});
/** A conversion action, whether it goes into the "conversions", and its conversions of the last 90 days. */
export const action = (category: string, allConversions: number, includeInConversionsMetric = true): Json => ({
  conversionAction: { resourceName: `customers/9000000011/conversionActions/${category.length}`, id: "1", category, includeInConversionsMetric },
  metrics: { allConversions },
});
const [search, pmax, video] = [campaign(1, "SEARCH"), campaign(2, "PERFORMANCE_MAX"), campaign(5, "VIDEO")];

export interface Fixture {
  customer: Json;
  accountDays: Json[];
  campaignDays: Json[];
  categories: Json[];
  campaigns: Json[];
  actions: Json[];
}
/** Now is 2026-12-24 14:30 in India and 01:00 in Los Angeles. */
export const FIXTURES: Record<string, Fixture> = {
  "9000000011": {
    customer: {
      resourceName: "customers/9000000011",
      id: "9000000011",
      descriptiveName: "Example Tea Store",
      currencyCode: "INR",
      timeZone: "Asia/Calcutta",
      status: "ENABLED",
      manager: false,
    },
    accountDays: [
      day("2026-12-24", "2345605000", "10000", "250", 9.5, { searchImpressionShare: 0.0999 }),
      day("2026-12-23", "1000004999", "9000", "200", 0, { searchImpressionShare: 0.45678 }),
      day("2026-12-17", "500000000", "4000", "90", 0),
      day("2026-12-10", "410100000", "3000", "80", 0),
    ],
    campaignDays: [
      day("2026-12-24", "2000005000", "8000", "200", 6.5, { searchImpressionShare: 0.0999 }, search),
      day("2026-12-24", "345600000", "2000", "50", 3, {}, pmax),
      day("2026-12-23", "1000004999", "9000", "200", 0, { searchImpressionShare: 0.45678 }, search),
      day("2026-12-10", "410100000", "3000", "80", 0, {}, search),
    ],
    categories: [
      converted("2026-12-24", search, "PURCHASE", 3.333333, 7499.503),
      converted("2026-12-24", search, "STORE_SALE", 0.666667, 1000.252),
      converted("2026-12-24", search, "SUBMIT_LEAD_FORM", 2, 20),
      // The same lead later on, and a page view: in the results, but no lead and no purchase.
      converted("2026-12-24", search, "QUALIFIED_LEAD", 0.5, 500),
      converted("2026-12-24", pmax, "PHONE_CALL_LEAD", 1, 1),
      converted("2026-12-24", pmax, "PAGE_VIEW", 2, 0),
    ],
    campaigns: [
      {
        campaign: { ...search, status: "ENABLED", startDateTime: "2026-12-21 00:00:00" },
        campaignBudget: { amountMicros: "2500000000", period: "DAILY", explicitlyShared: false },
      },
      {
        campaign: { ...pmax, status: "PAUSED", startDateTime: "2026-03-01 00:00:00" },
        campaignBudget: { amountMicros: "900000000", period: "DAILY", explicitlyShared: true },
      },
      {
        campaign: { ...campaign(3, "DISPLAY"), name: "Old campaign", status: "REMOVED", startDateTime: "2025-03-01 00:00:00" },
        campaignBudget: { amountMicros: "100000000", period: "DAILY", explicitlyShared: false },
      },
    ],
    actions: [
      action("PURCHASE", 40),
      action("SUBMIT_LEAD_FORM", 12),
      action("PHONE_CALL_LEAD", 3),
      action("QUALIFIED_LEAD", 5),
      action("PAGE_VIEW", 900),
      action("ADD_TO_CART", 70, false),
    ],
  },
  "9000000012": {
    customer: {
      resourceName: "customers/9000000012",
      id: "9000000012",
      descriptiveName: "Example Export Co",
      currencyCode: "USD",
      timeZone: "America/Los_Angeles",
      status: "ENABLED",
      manager: false,
    },
    accountDays: [day("2026-12-24", "12340000", "900", "20", 2), day("2026-12-23", "50000000", "1000", "30", 0)],
    campaignDays: [day("2026-12-24", "12340000", "900", "20", 2, {}, video)],
    categories: [converted("2026-12-24", video, "PURCHASE", 2, 99.5)],
    campaigns: [{
      campaign: { ...video, status: "ENABLED", startDateTime: "2026-12-20 00:00:00" },
      campaignBudget: { amountMicros: "5000000", period: "DAILY", explicitlyShared: false },
    }],
    actions: [action("PURCHASE", 2)],
  },
};

export interface Answer {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}
/** Google's refusal, with a text that must never be kept. searchStream sends it inside a list. */
export const refusal = (status: number, category: string, name: string, details?: Json): Answer => ({
  status,
  body: [{
    error: {
      code: status,
      message: `Refused for Example Tea Store ${ACCESS_TOKEN}`,
      status: "PERMISSION_DENIED",
      details: [{
        "@type": "type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure",
        errors: [{ errorCode: { [category]: name }, message: "Refused for Example Tea Store", ...(details ? { details } : {}) }],
        requestId: "fixture-request",
      }],
    },
  }],
});

/** what: "9000000011 customer", "... accountDays", "campaignDays", "categories", "actions", "campaigns"; or "token". */
export type Asked = { url: URL; init: RequestInit; what: string; query: string };

/**
 * Answers from FIXTURES, with every row in its own part of the list, as a stream may be cut. `override` may answer
 * first. A customer that is not in FIXTURES: Google's "no permission".
 */
export function fakeGoogle(override: (asked: Asked, n: number) => Answer | null = () => null) {
  const asked: Asked[] = [];
  const fetch: FetchLike = (input, init) => {
    const url = new URL(input);
    const token = url.hostname === "oauth2.googleapis.com";
    const query = token ? "" : String(JSON.parse(String(init.body)).query);
    const customer = /^\/v26\/customers\/(\d+)\/googleAds:searchStream$/.exec(url.pathname)?.[1] ?? "?";
    const list: keyof Fixture = query.includes("FROM conversion_action") ? "actions" : !query.includes("segments.date")
      ? query.includes("FROM customer") ? "customer" : "campaigns"
      : query.includes("conversion_action_category")
      ? "categories"
      : query.includes("FROM customer")
      ? "accountDays"
      : "campaignDays";
    asked.push({ url, init, query, what: token ? "token" : `${customer} ${list}` });
    const answer = override(asked.at(-1)!, asked.length) ?? ((): Answer => {
      if (token) return { body: { access_token: ACCESS_TOKEN, expires_in: 3599, token_type: "Bearer" } };
      const fixture = FIXTURES[customer];
      if (!fixture) return refusal(403, "authorizationError", "USER_PERMISSION_DENIED");
      if (list === "customer") return { body: [{ results: [{ customer: fixture.customer }], requestId: "x" }] };
      const [, from, to] = /BETWEEN '(\S+)' AND '(\S+)'/.exec(query) ?? [];
      const [, after, limit] = /campaign\.id > (\d+) ORDER BY campaign\.id LIMIT (\d+)/.exec(query) ?? [];
      const rows = fixture[list].filter((r) =>
        list === "actions" ? true : list === "campaigns"
          ? Number((r.campaign as Json).id) > Number(after)
          : String((r.segments as Json).date) >= from && String((r.segments as Json).date) <= to
      ).slice(0, limit ? Number(limit) : undefined);
      return { body: rows.map((r) => ({ results: [r], fieldMask: "x", requestId: "x" })) };
    })();
    return Promise.resolve(new Response(JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200, headers: answer.headers }));
  };
  return { fetch, asked };
}
