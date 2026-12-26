// A made-up Graph API (G-12, G-13). Written by hand from Meta's public reference, not recorded: no Meta account is
// connected yet. The first real connection has to confirm the shapes (docs/08). Every name, id and number is fictional.
import type { FetchLike } from "../_shared/http.ts";

export const TOKEN = "Fixture-Meta-Token-Not-A-Credential-0002";
export const ACCOUNT = {
  rupee: { id: "ad000000-0000-4000-8000-000000000001", externalId: "900000000000001", objective: "sales", isNew: false, awaited: false },
  dollar: { id: "ad000000-0000-4000-8000-000000000002", externalId: "900000000000002", objective: "leads", isNew: false, awaited: false },
  closed: { id: "ad000000-0000-4000-8000-000000000003", externalId: "900000000000003", objective: null, isNew: false, awaited: false },
};

type Json = Record<string, unknown>;
const action = (action_type: string, value: string, click?: string, view?: string): Json => ({
  action_type,
  value,
  ...(click === undefined ? {} : { "7d_click": click }),
  ...(view === undefined ? {} : { "1d_view": view }),
});
const day = (date: string, spend: string, impressions: string, clicks: string, more: Json = {}): Json => ({
  date_start: date,
  date_stop: date,
  spend,
  impressions,
  clicks,
  frequency: "1.234567",
  ...more,
});
/** "value" is another attribution on purpose: it must never be what is stored. */
const SALES = {
  actions: [
    action("link_click", "61", "60"),
    action("purchase", "99", "5", "1"),
    action("omni_purchase", "99", "5", "1"),
    action("lead", "8", "3"),
    action("onsite_conversion.lead_grouped", "8", "3"),
  ],
  action_values: [action("omni_purchase", "99999", "7499.50", "1000.255"), action("purchase", "99999", "7499.50", "1000.255")],
};
const campaign = (n: number, objective: string): Json => ({ campaign_id: `9100${n}`, campaign_name: `Campaign ${n}`, objective });

export interface Fixture {
  node: Json;
  accountDays: Json[];
  campaignDays: Json[];
  campaigns: Json[];
  ads: Json[];
  adFigures: Json[];
  gone: Json[];
}
const figures = (ad_id: string, from: string, to: string, spend: string, impressions: string, clicks: string, frequency: string): Json => ({
  ad_id,
  date_start: from,
  date_stop: to,
  spend,
  impressions,
  clicks,
  frequency,
  actions: [action("omni_purchase", "50", "4")],
});
/** Now is 2026-12-24 14:30 in India and 01:00 in Los Angeles; the figures of the ads end the day before. */
export const FIXTURES: Record<string, Fixture> = {
  act_900000000000001: {
    node: {
      id: "act_900000000000001",
      name: "Example Tea Store",
      currency: "INR",
      timezone_name: "Asia/Kolkata",
      timezone_offset_hours_utc: 5.5,
      account_status: 1,
      disable_reason: 0,
    },
    accountDays: [
      day("2026-12-24", "2345.60", "10000", "250", SALES),
      day("2026-12-23", "1000.005", "9000", "200", { actions: [action("link_click", "150", "150")] }),
      day("2026-12-18", "500", "4000", "90"),
      day("2026-12-10", "410.10", "3000", "80"),
    ],
    campaignDays: [
      day("2026-12-24", "2000", "8000", "200", { ...campaign(1, "OUTCOME_SALES"), ...SALES }),
      day("2026-12-24", "345.60", "2000", "50", { ...campaign(2, "OUTCOME_TRAFFIC"), actions: [action("link_click", "45", "40", "2")] }),
      day("2026-12-23", "1000.005", "9000", "200", campaign(1, "OUTCOME_SALES")),
    ],
    campaigns: [
      { id: "91001", name: "Campaign 1", effective_status: "ACTIVE", objective: "OUTCOME_SALES", daily_budget: "250000", start_time: "2026-12-21T09:00:00+0530" },
      { id: "91002", name: "Campaign 2", effective_status: "PAUSED", objective: "OUTCOME_TRAFFIC", start_time: "2026-03-01T09:00:00+0530" },
      { id: "91003", name: "Old campaign", effective_status: "ARCHIVED", objective: "LINK_CLICKS", start_time: "2025-03-01T09:00:00+0530" },
    ],
    ads: [
      {
        id: "92001",
        name: "Diwali carousel",
        effective_status: "ACTIVE",
        campaign: { id: "91001", objective: "OUTCOME_SALES" },
        creative: { id: "93001", object_type: "SHARE", thumbnail_url: "https://cdn.example.test/t1.jpg?sig=1", object_story_spec: { link_data: { child_attachments: [{ name: "a" }, { name: "b" }] } } },
      },
      {
        id: "92002",
        name: "Tea film",
        effective_status: "ADSET_PAUSED",
        campaign: { id: "91001", objective: "OUTCOME_SALES" },
        creative: { id: "93002", object_type: "VIDEO", video_id: "94001", thumbnail_url: "https://cdn.example.test/t2.jpg?access_token=x" },
      },
    ],
    adFigures: [
      figures("92001", "2026-11-26", "2026-12-23", "12000.50", "100000", "1500", "2.4"),
      figures("92001", "2026-12-17", "2026-12-23", "4000", "40000", "400", "3.61"),
      figures("92001", "2026-12-10", "2026-12-16", "3500", "35000", "700", "2.2"),
    ],
    gone: [{ id: "92009", effective_status: "DELETED" }],
  },
  act_900000000000002: {
    node: {
      id: "act_900000000000002",
      name: "Example Export Co",
      currency: "USD",
      timezone_name: "America/Los_Angeles",
      timezone_offset_hours_utc: -8,
      account_status: 9,
      disable_reason: 0,
    },
    accountDays: [day("2026-12-24", "12.34", "900", "20", { actions: [action("lead", "2", "1", "1")] }), day("2026-12-23", "50", "1000", "30")],
    campaignDays: [day("2026-12-24", "12.34", "900", "20", { ...campaign(5, "OUTCOME_LEADS"), actions: [action("lead", "2", "1", "1")] })],
    campaigns: [{ id: "91005", name: "Campaign 5", effective_status: "ACTIVE", objective: "OUTCOME_LEADS", daily_budget: "5000", start_time: "2026-12-20T09:00:00-0800" }],
    ads: [],
    adFigures: [],
    gone: [],
  },
};

export interface Answer {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}
export const refusal = (code: number, more: Json = {}): Answer => ({
  status: 400,
  body: { error: { message: `Error for Example Tea Store ${TOKEN}`, type: "OAuthException", code, fbtrace_id: "Ax", ...more } },
});

/** "act_1/insights account" and so on: what a request asks for, without its details. */
export type Asked = { url: URL; init: RequestInit; what: string };

/**
 * Answers from FIXTURES. Lists are cut into pages of `size`, with Meta's kind of "next" link (it has the token in it).
 * `override` may answer first. An account that is not in FIXTURES: Meta's "does not exist or no permission".
 */
export function fakeGraph(override: (asked: Asked, n: number) => Answer | null = () => null, size = 2) {
  const asked: Asked[] = [];
  const fetch: FetchLike = (input, init) => {
    const url = new URL(input);
    const [, , account, edge = ""] = url.pathname.split("/");
    const q = (name: string) => url.searchParams.get(name);
    const status = q("effective_status") ?? "";
    const kind = edge === "ads" && !status.includes("ACTIVE") ? "gone" : edge === "insights" ? `insights ${q("level")}` : edge;
    asked.push({ url, init, what: `${account}/${kind}` });
    const answer = override(asked.at(-1)!, asked.length) ?? ((): Answer => {
      const fixture = FIXTURES[account];
      if (!fixture) return refusal(100, { error_subcode: 33 });
      if (edge === "") return { body: fixture.node };
      const range = JSON.parse(q("time_range") ?? "null") as { since: string; until: string } | null;
      const inRange = (d: Json) => range === null || (String(d.date_start) >= range.since && String(d.date_start) <= range.until);
      const wanted = JSON.parse(q("filtering") ?? "[]")[0]?.value as string[] | undefined;
      const all = kind === "gone"
        ? fixture.gone
        : kind === "campaigns"
        ? fixture.campaigns
        : kind === "ads"
        ? fixture.ads
        : kind === "insights ad"
        ? fixture.adFigures.filter((f) => wanted!.includes(String(f.ad_id)))
        : (kind === "insights campaign" ? fixture.campaignDays : fixture.accountDays).filter(inRange);
      const start = Number(q("after") ?? 0);
      const pageSize = kind === "insights account" || kind === "insights ad" ? 500 : size;
      const end = start + pageSize;
      const paging = { cursors: { before: String(start), after: String(end) }, ...(end < all.length ? { next: `${url}&access_token=${TOKEN}&after=${end}` } : {}) };
      return { body: { data: all.slice(start, end), paging } };
    })();
    return Promise.resolve(new Response(JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200, headers: answer.headers }));
  };
  return { fetch, asked };
}
