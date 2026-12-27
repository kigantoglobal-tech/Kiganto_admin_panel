// lead-intake (P2-T09): no network, no database. Every name, number and address is made up; the Meta answers follow
// Meta's API reference and are not recorded.

import { assertEquals } from "@std/assert";
import {
  type Deps,
  handle,
  hmacHex,
  MAX_WEBSITE_BYTES,
  META_FETCH_MAX,
  META_FETCH_MS,
  META_SIGNATURE_HEADER,
  SIGNATURE_HEADER,
  signedBytes,
  websiteLead,
} from "./handler.ts";
import { mapMetaLead, type MetaLeads, metaLeadsFromEnv } from "./meta.ts";
import type { Lead } from "./text.ts";

const SECRET = "fictional-website-secret-0123456789abcdef";
const APP_SECRET = "fictional-app-secret-0123456789abcdef";
const VERIFY = "fictional-verify-token-0123456789abcdef";
const NOW_S = 1_798_000_000;
const DELIVERY = "5f0c6a1e-0000-4000-8000-000000000001";
const FORM = {
  delivery_id: DELIVERY,
  company_name: "Demo Foods",
  contact_name: "Riya Sample",
  email: "riya.sample@demo-foods.test",
  phone: "+91 00000 12345",
  services: ["social_media"],
  message: "We want help with our launch.",
};

const encode = (value: unknown) => new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));

function setup(over: Partial<Deps> = {}) {
  const seen = new Map<string, string>();
  const calls = { website: [] as [string, Lead][], meta: [] as unknown[], stored: [] as unknown[], logs: [] as string[], fetched: [] as string[] };
  let used = 0;
  const waiting: string[] = [];
  const deps: Deps = {
    websiteSecret: SECRET,
    metaAppSecret: APP_SECRET,
    metaVerifyToken: VERIFY,
    metaPageIds: ["800"],
    meta: null,
    // As public.receive_website_lead: one lead per delivery id, 30 in a window.
    receiveWebsite: (id, hash, lead) => {
      const before = seen.get(id);
      if (before !== undefined) return Promise.resolve(before === hash ? "repeat" : "reused");
      if ((used += 1) > 30) return Promise.resolve("limited");
      seen.set(id, hash);
      calls.website.push([id, lead]);
      return Promise.resolve("created");
    },
    receiveMeta: (leads) => {
      calls.meta.push(leads);
      waiting.push(...leads.map((lead) => lead.lead_id));
      return Promise.resolve("ok");
    },
    metaToFetch: () => Promise.resolve(waiting.slice(0, META_FETCH_MAX)),
    storeMeta: (id, lead, error, counts) => {
      calls.stored.push([id, lead?.company_name ?? null, error, counts]);
      return Promise.resolve();
    },
    nowMs: () => NOW_S * 1000,
    log: (line) => calls.logs.push(line),
    ...over,
  };
  return { deps, calls };
}

async function websiteRequest(body: unknown, options: { t?: number; secret?: string; signature?: string | null; sent?: unknown } = {}) {
  const t = options.t ?? NOW_S;
  const signature = options.signature === undefined ? `t=${t},v1=${await hmacHex(options.secret ?? SECRET, signedBytes(t, encode(body)))}` : options.signature;
  return new Request("https://x.test/functions/v1/lead-intake/website", {
    method: "POST",
    headers: signature === null ? {} : { [SIGNATURE_HEADER]: signature },
    body: encode(options.sent ?? body),
  });
}
const metaRequest = async (body: unknown, secret = APP_SECRET) =>
  new Request("https://x.test/lead-intake/meta", {
    method: "POST",
    headers: { [META_SIGNATURE_HEADER]: `sha256=${await hmacHex(secret, encode(body))}` },
    body: encode(body),
  });
const answer = async (response: Response) => [response.status, await response.json()];
const REFUSED = [401, { error: "unauthorized" }];

Deno.test("the signature example in docs/08", async () => {
  assertEquals(
    await hmacHex("0123456789abcdef0123456789abcdef", signedBytes(1798000000, encode('{"company_name":"Demo Foods"}'))),
    "baa8285fbf2d985b5c030a12a4062d7d1943c1759e7b6ee770ce05bd8897c1d5",
  );
});

Deno.test("a signed website lead is taken, with plain text", async () => {
  const s = setup();
  const form = { ...FORM, company_name: "  Demo\u202e \u0007Foods ", message: "Hello\r\n\r\n\r\n\r\n<b>there</b>\u200b" };
  assertEquals(await answer(await handle(await websiteRequest(form), s.deps)), [202, { ok: true }]);
  assertEquals(s.calls.website, [[DELIVERY, {
    company_name: "Demo Foods",
    contact_name: "Riya Sample",
    email: "riya.sample@demo-foods.test",
    phone: "+91 00000 12345",
    city: null,
    source_detail: null,
    message: "Hello\n\n<b>there</b>",
    services: ["social_media"],
  }]]);
});

Deno.test("a missing, wrong, moved or old signature is refused with one and the same answer", async () => {
  const s = setup();
  const requests = [
    await websiteRequest(FORM, { signature: null }),
    await websiteRequest(FORM, { signature: "t=1,v1=nothex" }),
    await websiteRequest(FORM, { secret: `${SECRET}x` }),
    await websiteRequest(FORM, { sent: { ...FORM, company_name: "Other Foods" } }),
    await websiteRequest(FORM, { t: NOW_S - 301 }),
    await websiteRequest(FORM, { t: NOW_S + 61 }),
    // The right signature under another time.
    await websiteRequest(FORM, { signature: `t=${NOW_S},v1=${await hmacHex(SECRET, signedBytes(NOW_S - 400, encode(FORM)))}` }),
  ];
  for (const request of requests) assertEquals(await answer(await handle(request, s.deps)), REFUSED);
  assertEquals(s.calls.website, []);
  assertEquals((await handle(await websiteRequest(FORM, { t: NOW_S - 300 }), s.deps)).status, 202);
});

Deno.test("without a secret, or with a short one, the route is off", async () => {
  for (const secret of [undefined, "", "short"]) {
    const s = setup({ websiteSecret: secret, metaAppSecret: secret, metaVerifyToken: secret });
    assertEquals(await answer(await handle(await websiteRequest(FORM, { secret: secret || "x" }), s.deps)), REFUSED);
    assertEquals(await answer(await handle(await metaRequest({}, secret || "x"), s.deps)), REFUSED);
    const url = `https://x.test/lead-intake/meta?hub.mode=subscribe&hub.verify_token=${secret ?? ""}&hub.challenge=1`;
    assertEquals((await handle(new Request(url), s.deps)).status, 403);
  }
});

Deno.test("the same delivery twice is one lead, and looks the same; its id with another body is refused", async () => {
  const s = setup();
  const first = await answer(await handle(await websiteRequest(FORM), s.deps));
  const replayed = await answer(await handle(await websiteRequest(FORM), s.deps));
  const later = await answer(await handle(await websiteRequest(FORM, { t: NOW_S - 20 }), s.deps));
  assertEquals([first, replayed, later], [[202, { ok: true }], [202, { ok: true }], [202, { ok: true }]]);
  assertEquals(await answer(await handle(await websiteRequest({ ...FORM, city: "Kochi" }), s.deps)), [409, { error: "delivery_id_used" }]);
  assertEquals(s.calls.website.length, 1);
});

Deno.test("too large: refused before the signature is checked, also when the length is not given", async () => {
  const s = setup();
  const big = { ...FORM, message: "x".repeat(MAX_WEBSITE_BYTES) };
  assertEquals(await answer(await handle(await websiteRequest(big), s.deps)), [413, { error: "too_large" }]);
  let pulled = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1;
      controller.enqueue(new Uint8Array(1024));
    },
  });
  const request = new Request("https://x.test/lead-intake/website", {
    method: "POST",
    headers: { [SIGNATURE_HEADER]: `t=${NOW_S},v1=${"0".repeat(64)}` },
    body: endless,
    duplex: "half",
  } as RequestInit);
  assertEquals((await handle(request, s.deps)).status, 413);
  assertEquals(pulled < 25, true);
});

Deno.test("a flood is slowed down, and a repeated delivery still gets its answer", async () => {
  const s = setup();
  const ids = Array.from({ length: 31 }, (_, i) => `5f0c6a1e-0000-4000-8000-${String(i).padStart(12, "0")}`);
  const answers = [];
  for (const id of ids) answers.push((await handle(await websiteRequest({ ...FORM, delivery_id: id }), s.deps)).status);
  assertEquals([answers.filter((status) => status === 202).length, answers.at(-1)], [30, 429]);
  assertEquals((await handle(await websiteRequest({ ...FORM, delivery_id: ids[0] }), s.deps)).status, 202);
});

Deno.test("every field is checked, and an answer names fields, never values", async () => {
  const wrong = (change: Record<string, unknown>) => {
    const read = websiteLead({ ...FORM, ...change });
    return "wrong" in read ? read.wrong : [];
  };
  assertEquals(wrong({}), []);
  assertEquals(wrong({ company_name: " \u200b " }), ["company_name"]);
  assertEquals(wrong({ company_name: "x".repeat(201) }), ["company_name"]);
  assertEquals(wrong({ company_name: "Win at https://evil.test" }), ["company_name"]);
  assertEquals(wrong({ contact_name: "<script>" }), ["contact_name"]);
  assertEquals(wrong({ email: "not an address" }), ["email"]);
  assertEquals(wrong({ email: ["a@b.test"] }), ["email"]);
  assertEquals(wrong({ phone: "call me" }), ["phone"]);
  assertEquals(wrong({ phone: "", email: "" }), ["email_or_phone"]);
  assertEquals(wrong({ message: "x".repeat(2001) }), ["message"]);
  assertEquals(wrong({ services: ["Social media"] }), ["services"]);
  assertEquals(wrong({ delivery_id: "1" }), ["delivery_id"]);
  assertEquals(wrong({ owner_id: "x", stage: "active" }), ["unknown_field"]);
  const s = setup();
  assertEquals(await answer(await handle(await websiteRequest({ ...FORM, email: "secret words" }), s.deps)), [400, { error: "invalid", fields: ["email"] }]);
  assertEquals(await answer(await handle(await websiteRequest("[1]"), s.deps)), [400, { error: "not_json" }]);
});

Deno.test("no lead text in a log line or an error, also when the database fails", async () => {
  const s = setup({ receiveWebsite: () => Promise.reject(new Error("Failing row contains (Demo Foods, riya.sample@demo-foods.test)")) });
  assertEquals(await answer(await handle(await websiteRequest(FORM), s.deps)), [503, { error: "unavailable" }]);
  await handle(await websiteRequest({ ...FORM, city: "https://Kochi" }), s.deps);
  assertEquals(s.calls.logs, ["[lead-intake] website failed", "[lead-intake] website invalid: city"]);
});

Deno.test("other routes and methods", async () => {
  const s = setup();
  assertEquals((await handle(new Request("https://x.test/lead-intake"), s.deps)).status, 404);
  assertEquals((await handle(new Request("https://x.test/lead-intake/website"), s.deps)).status, 405);
  assertEquals((await handle(new Request("https://x.test/lead-intake/meta", { method: "PUT" }), s.deps)).status, 405);
});

// ------------------------------------------------------------------ Meta

const change = (id: unknown, field = "leadgen") => ({ field, value: { leadgen_id: id, form_id: "900", page_id: "800", created_time: NOW_S } });
const webhook = (...changes: unknown[]) => ({ object: "page", entry: [{ id: "800", time: NOW_S, changes }] });
const GRAPH = {
  id: "700",
  campaign_name: "Festive launch",
  field_data: [
    { name: "full_name", values: ["Kabir Sample"] },
    { name: "email", values: ["kabir.sample@demo-foods.test"] },
    { name: "phone_number", values: ["+910000012345"] },
    { name: "company_name", values: ["Demo Foods www.evil.test"] },
    { name: "What do you need?", values: ["Ads", "SEO"] },
  ],
};

Deno.test("Meta's handshake answers the challenge only for the right token", async () => {
  const s = setup();
  const ask = (query: string) => handle(new Request(`https://x.test/lead-intake/meta?${query}`), s.deps);
  const good = await ask(`hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1158201444`);
  assertEquals([good.status, await good.text(), good.headers.get("content-type")], [200, "1158201444", "text/plain"]);
  assertEquals((await ask(`hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`)).status, 403);
  assertEquals((await ask(`hub.verify_token=${VERIFY}&hub.challenge=1`)).status, 403);
  assertEquals((await ask(`hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=%3Cscript%3E`)).status, 403);
});

Deno.test("Meta: a signed webhook keeps the lead ids; without a connection nothing is fetched", async () => {
  const s = setup();
  const body = webhook(change("700"), change(701), change("x'); drop"), change("702", "feed"), null);
  assertEquals(await answer(await handle(await metaRequest(body), s.deps)), [200, { ok: true }]);
  assertEquals(s.calls.meta, [[{ lead_id: "700", form_id: "900" }, { lead_id: "701", form_id: "900" }]]);
  assertEquals(s.calls.stored, []);
  assertEquals(await answer(await handle(await metaRequest(body, `${APP_SECRET}x`), s.deps)), REFUSED);
  assertEquals((await handle(await metaRequest({ object: "user", entry: [] }), s.deps)).status, 200);
  assertEquals(s.calls.meta.length, 1);
});

Deno.test("Meta, connected: leads are fetched; an outage asks Meta to send again, a refusal is counted", async () => {
  const results: Record<string, Awaited<ReturnType<MetaLeads["fetchLead"]>>> = {
    "700": { ok: true, lead: mapMetaLead(GRAPH) },
    "701": { ok: false, retry: false, detail: "http_400" },
    "702": { ok: false, retry: true, detail: "http_500" },
  };
  const s = setup({ meta: { fetchLead: (id) => Promise.resolve(results[id]) } });
  assertEquals((await handle(await metaRequest(webhook(change("700"), change("701"))), s.deps)).status, 200);
  assertEquals(s.calls.stored, [["700", "Demo Foods evil.test", null, false], ["701", null, "http_400", true]]);
  assertEquals((await handle(await metaRequest(webhook(change("702"))), s.deps)).status, 503);
  assertEquals(s.calls.stored.at(-1), ["702", null, "http_500", false]);
});

Deno.test("Meta: the answers of a form become a lead", () => {
  assertEquals(mapMetaLead(GRAPH), {
    company_name: "Demo Foods evil.test",
    contact_name: "Kabir Sample",
    email: "kabir.sample@demo-foods.test",
    phone: "+910000012345",
    city: null,
    source_detail: "Festive launch",
    message: "What do you need?: Ads, SEO",
    services: [],
  });
  assertEquals(mapMetaLead(null).company_name, null);
});

Deno.test("Meta: no call without LIVE_CALLS and a token; the token goes in a header, never in the address", async () => {
  const env = (values: Record<string, string>) => (name: string) => values[name];
  const never = () => Promise.reject(new Error("no call"));
  assertEquals(metaLeadsFromEnv(env({ META_LEADS_ACCESS_TOKEN: "t" }), never), null);
  assertEquals(metaLeadsFromEnv(env({ LIVE_CALLS: "1" }), never), null);
  const asked: [string, unknown][] = [];
  const client = metaLeadsFromEnv(env({ LIVE_CALLS: "1", META_LEADS_ACCESS_TOKEN: "fictional" }), (url, init) => {
    asked.push([url, init.headers]);
    return Promise.resolve(new Response(JSON.stringify(GRAPH), { status: asked.length === 1 ? 200 : 429 }));
  })!;
  assertEquals((await client.fetchLead("700")).ok, true);
  assertEquals(await client.fetchLead("700"), { ok: false, retry: true, detail: "http_429" });
  asked.length = 1;
  const refused = (body: unknown) =>
    metaLeadsFromEnv(env({ LIVE_CALLS: "1", META_LEADS_ACCESS_TOKEN: "fictional" }), () => Promise.resolve(new Response(JSON.stringify(body), { status: 400 })))!.fetchLead("700");
  assertEquals(await refused({ error: { code: 190, message: "Token fictional has expired" } }), { ok: false, retry: true, detail: "meta_190" });
  assertEquals(await refused({ error: { code: 100 } }), { ok: false, retry: false, detail: "http_400" });
  assertEquals(asked[0], ["https://graph.facebook.com/v24.0/700?fields=field_data,campaign_name", { Authorization: "Bearer fictional" }]);
});

Deno.test("M-1: a lead the database does not take is counted, and the ones behind it are stored", async () => {
  const s = setup({ meta: { fetchLead: () => Promise.resolve({ ok: true, lead: mapMetaLead(GRAPH) }) } });
  const store = s.deps.storeMeta;
  s.deps.storeMeta = (id, lead, error, counts) => id === "700" && lead ? Promise.reject(new Error("22P02")) : store(id, lead, error, counts);
  assertEquals((await handle(await metaRequest(webhook(change("700"), change("701"))), s.deps)).status, 200);
  assertEquals(s.calls.stored, [["700", null, "not_stored", true], ["701", "Demo Foods evil.test", null, false]]);
  // The database is away: nothing can be noted, so Meta is asked to send again.
  s.deps.storeMeta = () => Promise.reject(new Error("57P01"));
  assertEquals((await handle(await metaRequest(webhook(change("702"))), s.deps)).status, 503);
});

Deno.test("M-1, M-2: text cut in the middle of an emoji is still text", async () => {
  const lead = mapMetaLead({ field_data: [{ name: "Notes?", values: [`${"x".repeat(999)}\u{1f600}`] }, { name: "company_name", values: [`${"y".repeat(199)}\u{1f600}`] }] });
  assertEquals([lead.message?.length, lead.message?.isWellFormed()], [1007, true]);
  assertEquals([lead.company_name?.length, lead.company_name?.isWellFormed()], [199, true]);
  const s = setup();
  // JSON.stringify writes half an emoji as \ud83d, as a website that cuts by length does.
  assertEquals((await handle(await websiteRequest({ ...FORM, company_name: "Demo \ud83d", message: "Hi \ude00\ud83d" }), s.deps)).status, 202);
  assertEquals([s.calls.website[0][1].company_name, s.calls.website[0][1].message], ["Demo \ufffd", "Hi \ufffd\ufffd"]);
});

Deno.test("L-2: invisible characters go, a name needs a letter or digit, and Indian scripts and emoji keep their joiners", () => {
  const read = (company_name: string) => {
    const result = websiteLead({ ...FORM, company_name });
    return "wrong" in result ? result.wrong : result.lead.company_name;
  };
  assertEquals(read("De\u061cm\u180eo\u3164 \u2800Fo\ufff9o\u{e0041}ds\u200d"), "Demo Foods");
  for (const nothing of ["\u3164", "\u2800\u061c", "\u200d", "---"]) assertEquals(read(nothing), ["company_name"]);
  assertEquals(read("\u0915\u094d\u200d\u0937 \u{1f468}\u200d\u{1f469}"), "\u0915\u094d\u200d\u0937 \u{1f468}\u200d\u{1f469}");
  assertEquals(mapMetaLead({ field_data: [{ name: "company_name", values: ["\u3164"] }] }).company_name, null);
});

Deno.test("L-5: only Kiganto's own pages count, and without the list the route is off", async () => {
  const s = setup();
  const other = { ...change("700"), value: { leadgen_id: "700", page_id: "801" } };
  const unnamed = { field: "leadgen", value: { leadgen_id: "701" } };
  assertEquals((await handle(await metaRequest(webhook(other, unnamed)), s.deps)).status, 200);
  assertEquals(s.calls.meta, [[{ lead_id: "701", form_id: null }]]);
  await handle(await metaRequest({ object: "page", entry: [{ id: "801", changes: [change("702")] }] }), s.deps);
  assertEquals(s.calls.meta.length, 1);
  const off = setup({ metaPageIds: [] });
  assertEquals(await answer(await handle(await metaRequest(webhook(change("700"))), off.deps)), REFUSED);
  assertEquals(off.calls.logs, ["[lead-intake] meta refused: page_ids_not_set"]);
});

Deno.test("L-6: after ten seconds the rest waits for Meta's next delivery", async () => {
  let now = NOW_S * 1000;
  const s = setup({
    nowMs: () => now,
    meta: { fetchLead: () => ((now += META_FETCH_MS / 2), Promise.resolve({ ok: true, lead: mapMetaLead(GRAPH) })) },
  });
  assertEquals((await handle(await metaRequest(webhook(change("700"), change("701"), change("702"))), s.deps)).status, 503);
  assertEquals(s.calls.stored.length, 2);
});
