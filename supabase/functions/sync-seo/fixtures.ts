// A made-up Google for the tests: the token endpoint, Search Console and the GA4 Data API. The answers were written
// by hand from Google's public reference, not recorded: no account is connected yet. Every website, number and
// keyword is fictional, and the service account's key is made anew in every test run (G-06, G-12, G-13).

import { decode, encode } from "../_shared/base64url.ts";
import type { FetchLike } from "../_shared/http.ts";
import type { SeoTarget } from "./seo.ts";

export const SITE = {
  tea: { id: "5e000000-0000-4000-8000-000000000001", property: "sc-domain:example-tea.test", domain: "example-tea.test", isNew: false, keywords: ["assam tea", "tea (loose) 1kg"] },
  shoes: { id: "5e000000-0000-4000-8000-000000000002", property: "https://www.example-shoes.test/", domain: "example-shoes.test", isNew: false, keywords: [] },
  closed: { id: "5e000000-0000-4000-8000-000000000003", property: "sc-domain:example-closed.test", domain: "example-closed.test", isNew: false, keywords: ["never read"] },
} satisfies Record<string, SeoTarget>;
export const VISITS = {
  tea: { id: SITE.tea.id, property: "300000001", domain: "example-tea.test", isNew: false, keywords: [] },
  shoes: { id: SITE.shoes.id, property: "300000002", domain: "example-shoes.test", isNew: false, keywords: [] },
  closed: { id: SITE.closed.id, property: "300000003", domain: "example-closed.test", isNew: false, keywords: [] },
} satisfies Record<string, SeoTarget>;

/** Per property: day -> clicks, impressions, position. 20 December has no row; nothing after the 22nd is final. */
const SEARCH: Record<string, Record<string, [number, number, number]>> = {
  "sc-domain:example-tea.test": {
    "2025-09-10": [3, 90, 14.25],
    "2026-12-18": [40, 1000, 8.123456],
    "2026-12-19": [42, 1100, 7.9],
    "2026-12-21": [55, 1200, 6.5],
    "2026-12-22": [0, 12, 21],
  },
  "https://www.example-shoes.test/": { "2026-12-22": [7, 80, 3] },
};
/** Per property: search -> position over the days asked for. */
const QUERIES: Record<string, Record<string, number>> = {
  "sc-domain:example-tea.test": { "assam tea": 2.96, "assam tea price": 9, "tea (loose) 1kg": 11.4 },
};
/** The host that every visit of a GA4 property went to. */
const HOSTS: Record<string, string> = { "300000001": "www.example-tea.test", "300000002": "example-shoes.test" };
/** Per property: day -> sessions, key events, as Google sends them. The 24th is still running. */
const SESSIONS: Record<string, Record<string, [string, string]>> = {
  "300000001": { "20261221": ["61", "2"], "20261222": ["58", "1.5"], "20261223": ["70", "0"], "20261224": ["12", "0"] },
  "300000002": { "20261223": ["9", "1"] },
};

export const NO_ACCESS = { error: { code: 403, message: "secret text about example-closed.test", status: "PERMISSION_DENIED", errors: [{ reason: "forbidden" }] } };

export interface Asked {
  host: string;
  /** The property, or "token". */
  about: string;
  // deno-lint-ignore no-explicit-any
  body: any;
}
export type Answer = { status: number; body?: unknown; headers?: Record<string, string> } | Error;

let pair: Promise<{ key: CryptoKey; secret: string }> | null = null;
/** A service account's key file, with a key of this run. */
export function keyFile(): Promise<{ key: CryptoKey; secret: string }> {
  pair ??= (async () => {
    const keys = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    );
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", keys.privateKey));
    const base64 = encode(pkcs8).replace(/-/g, "+").replace(/_/g, "/");
    const secret = JSON.stringify({
      type: "service_account",
      client_email: "seo-reader@example-project.iam.gserviceaccount.test",
      private_key: `-----BEGIN PRIVATE KEY-----\n${base64.match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`,
      token_uri: "https://oauth2.googleapis.com/token",
    });
    return { key: keys.publicKey, secret };
  })();
  return pair;
}
export const ACCESS_TOKEN = "Fixture-Access-Token-0001";

/** `override` may answer first (null: the answers above). */
export function fakeGoogle(override: (asked: Asked, n: number) => Answer | null = () => null) {
  const asked: Asked[] = [];
  const claims: Record<string, unknown>[] = [];
  const reply = ({ status, body, headers }: Exclude<Answer, Error>) => new Response(JSON.stringify(body ?? {}), { status, headers });
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input);
    if (url.hostname === "oauth2.googleapis.com") {
      const form = new URLSearchParams(String(init.body));
      const call = { host: url.hostname, about: "token", body: form.get("grant_type") };
      asked.push(call);
      const other = override(call, asked.length);
      if (other instanceof Error) throw other;
      if (other) return reply(other);
      const [head, part, signature] = form.get("assertion")!.split(".");
      const good = await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        (await keyFile()).key,
        decode(signature) as Uint8Array<ArrayBuffer>,
        new TextEncoder().encode(`${head}.${part}`),
      );
      claims.push(JSON.parse(new TextDecoder().decode(decode(part))));
      return reply(good ? { status: 200, body: { access_token: ACCESS_TOKEN, expires_in: 3599, token_type: "Bearer" } } : { status: 400, body: { error: "invalid_grant" } });
    }
    const [, about] = /\/(?:sites|properties)\/([^/:]+)/.exec(url.pathname) ?? [];
    const call: Asked = { host: url.hostname, about: decodeURIComponent(about ?? ""), body: JSON.parse(String(init.body)) };
    asked.push(call);
    if (new Headers(init.headers).get("authorization") !== `Bearer ${ACCESS_TOKEN}`) return reply({ status: 401 });
    const other = override(call, asked.length);
    if (other instanceof Error) throw other;
    return reply(other ?? (url.hostname === "www.googleapis.com" ? search(call) : analytics(call)));
  };
  return { fetch, asked, claims };
}

function search({ about, body }: Asked): Exclude<Answer, Error> {
  const days = SEARCH[about];
  if (!days) return { status: 403, body: NO_ACCESS };
  if (body.dimensions[0] === "date") {
    const rows = Object.entries(days)
      .filter(([day]) => day >= body.startDate && day <= body.endDate)
      .map(([day, [clicks, impressions, position]]) => ({ keys: [day], clicks, impressions, ctr: clicks / impressions, position }));
    // No days at all: Google leaves "rows" out.
    return { status: 200, body: { ...(rows.length > 0 ? { rows } : {}), responseAggregationType: "byProperty" } };
  }
  const pattern = new RegExp(body.dimensionFilterGroups[0].filters[0].expression, "u");
  const rows = Object.entries(QUERIES[about] ?? {})
    .filter(([query]) => pattern.test(query))
    .map(([query, position]) => ({ keys: [query], clicks: 4, impressions: 50, ctr: 0.08, position }));
  return { status: 200, body: { ...(rows.length > 0 ? { rows } : {}), responseAggregationType: "byProperty" } };
}

function analytics({ about, body }: Asked): Exclude<Answer, Error> {
  const days = SESSIONS[about];
  if (!days) return { status: 403, body: NO_ACCESS };
  const plain = (day: string) => day.replaceAll("-", "");
  const host = body.dimensionFilter.andGroup.expressions[1].filter;
  const visited = host.fieldName === "hostName" && new RegExp(host.stringFilter.value, "i").test(HOSTS[about]);
  const rows = Object.entries(days)
    .filter(([day]) => visited && day >= plain(body.dateRanges[0].startDate) && day <= plain(body.dateRanges[0].endDate))
    .map(([day, [sessions, keyEvents]]) => ({ dimensionValues: [{ value: day }], metricValues: [{ value: sessions }, { value: keyEvents }] }));
  return {
    status: 200,
    body: {
      dimensionHeaders: [{ name: "date" }],
      metricHeaders: [{ name: "sessions", type: "TYPE_INTEGER" }, { name: "keyEvents", type: "TYPE_FLOAT" }],
      ...(rows.length > 0 ? { rows, rowCount: rows.length } : {}),
      metadata: { currencyCode: "INR", timeZone: "America/New_York" },
      kind: "analyticsData#runReport",
    },
  };
}
