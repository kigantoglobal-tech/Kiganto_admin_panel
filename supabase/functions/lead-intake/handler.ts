// lead-intake (P2-T09, docs/02 F2, docs/08 "Lead intake"): leads from outside the panel. Two routes:
//
//   POST /lead-intake/website   a lead from Kiganto's website form, sent by the website's server:
//                                 x-kiganto-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>
//                               over the exact bytes of the body. Good for five minutes. The body's delivery_id
//                               makes a delivery that comes twice one lead.
//   GET  /lead-intake/meta      Meta's verification handshake.
//   POST /lead-intake/meta      Meta lead ads: signed with the app secret over the body (X-Hub-Signature-256). It
//                               carries ids only. They are kept, and the leads are fetched when Meta is connected
//                               (LIVE_CALLS, meta.ts).
//
// What comes in is a stranger's text. It is checked field by field, kept as plain text, and never logged. No answer
// says anything about leads that exist: a new lead, a repeated delivery and a duplicate look the same (202).
// A secret that is missing or shorter than 32 characters turns its route off (fail closed).

import { json, MIN_SECRET_LENGTH, sameSecret } from "../_shared/auth.ts";
import type { MetaLeads } from "./meta.ts";
import { type Lead, oneLine, paragraphs, readable } from "./text.ts";

export const SIGNATURE_HEADER = "x-kiganto-signature";
export const META_SIGNATURE_HEADER = "x-hub-signature-256";
export const MAX_AGE_S = 300;
export const MAX_SKEW_S = 60;
export const MAX_WEBSITE_BYTES = 16 * 1024;
export const MAX_META_BYTES = 256 * 1024;
/** Meta waits only a short time for an answer; what is left is fetched with the next delivery. */
export const META_FETCH_MS = 10_000;
/** As many as public.meta_leads_to_fetch gives at once. */
export const META_FETCH_MAX = 25;

export interface MetaLeadId {
  lead_id: string;
  form_id: string | null;
}

export interface Deps {
  websiteSecret: string | undefined;
  metaAppSecret: string | undefined;
  metaVerifyToken: string | undefined;
  /** Kiganto's own Facebook pages. The app may also be connected to client pages; their leads are not ours. */
  metaPageIds: string[];
  /** Null until Meta is connected: then the ids are only kept. */
  meta: MetaLeads | null;
  receiveWebsite(deliveryId: string, bodyHash: string, lead: Lead): Promise<"created" | "repeat" | "reused" | "limited">;
  receiveMeta(leads: MetaLeadId[]): Promise<"ok" | "limited">;
  metaToFetch(): Promise<string[]>;
  /** `counts`: the lead was refused, which uses up one of its tries. An outage does not. */
  storeMeta(leadId: string, lead: Lead | null, error: string | null, counts: boolean): Promise<void>;
  nowMs(): number;
  /** Fixed codes only: never a field's value, a header or an id. */
  log(line: string): void;
}

const encoder = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacHex(secret: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, bytes));
}

/** The bytes the website signs: "<t>.", then the body as it is sent. */
export function signedBytes(t: number, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const head = encoder.encode(`${t}.`);
  const out = new Uint8Array(head.length + body.length);
  out.set(head);
  out.set(body, head.length);
  return out;
}

/** The body, or null as soon as it is larger than `limit`, whatever Content-Length says. */
export async function readBody(req: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(req.headers.get("content-length") ?? "0") > limit) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function parse(body: Uint8Array): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ fields

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\].]{2,}$/;
const PHONE = /^[0-9+()\-./ ]{7,40}$/;
/** A name with a web address or a tag in it is not a name. */
const NOT_A_NAME = /[<>]|:\/\/|www\./i;

const FIELDS = ["delivery_id", "company_name", "contact_name", "email", "phone", "city", "services", "message", "page"];

/** The lead in a website delivery, or the names of the fields that are wrong. Values are never repeated back. */
export function websiteLead(body: Record<string, unknown>): { deliveryId: string; lead: Lead } | { wrong: string[] } {
  const wrong = Object.keys(body).filter((name) => !FIELDS.includes(name)).map(() => "unknown_field").slice(0, 1);
  const text = (name: string, max: number, ok: (value: string) => boolean = () => true, clean = oneLine): string | null => {
    const value = body[name] ?? "";
    if (typeof value !== "string" || value.length > max || !ok(clean(value))) {
      wrong.push(name);
      return null;
    }
    return clean(value) || null;
  };
  const name = (value: string) => !NOT_A_NAME.test(value);
  const deliveryId = text("delivery_id", 36, (value) => UUID.test(value)) ?? "";
  const lead: Lead = {
    company_name: text("company_name", 200, (value) => readable(value) && name(value)),
    contact_name: text("contact_name", 200, name),
    email: text("email", 254, (value) => value === "" || EMAIL.test(value)),
    phone: text("phone", 40, (value) => value === "" || (PHONE.test(value) && value.replace(/[^0-9]/g, "").length >= 7)),
    city: text("city", 120, name),
    source_detail: text("page", 200),
    message: text("message", 2000, undefined, paragraphs),
    services: [],
  };
  const services = body.services ?? [];
  if (Array.isArray(services) && services.length <= 20 && services.every((code) => typeof code === "string" && /^[a-z0-9_]{1,60}$/.test(code))) {
    lead.services = services as string[];
  } else {
    wrong.push("services");
  }
  if (!lead.email && !lead.phone && !wrong.includes("email") && !wrong.includes("phone")) wrong.push("email_or_phone");
  return wrong.length > 0 ? { wrong } : { deliveryId: deliveryId.toLowerCase(), lead };
}

/** The lead ids in a Meta webhook. Anything that is not a lead form entry of one of our pages is left out. */
export function metaLeadIds(body: Record<string, unknown>, pages: readonly string[]): MetaLeadId[] {
  const id = (value: unknown) =>
    typeof value === "string" && /^[0-9]{1,40}$/.test(value) ? value : Number.isSafeInteger(value) && Number(value) > 0 ? String(value) : null;
  const list = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value) ? value.filter((item) => typeof item === "object" && item !== null) : [];
  if (body.object !== "page") return [];
  return list(body.entry)
    .flatMap((entry) => list(entry.changes).map((change) => ({ change, entryPage: id(entry.id) })))
    .filter(({ change }) => change.field === "leadgen" && typeof change.value === "object" && change.value !== null)
    .flatMap(({ change, entryPage }) => {
      const value = change.value as Record<string, unknown>;
      const lead = id(value.leadgen_id);
      // Both name the page; when they differ, neither is believed.
      const page = value.page_id === undefined ? entryPage : id(value.page_id);
      const ours = page !== null && pages.includes(page) && (entryPage === null || entryPage === page);
      return lead && ours ? [{ lead_id: lead, form_id: id(value.form_id) }] : [];
    });
}

// ------------------------------------------------------------------ routes

const unauthorized = () => json(401, { error: "unauthorized" });
const tooLarge = () => json(413, { error: "too_large" });
const limited = () => json(429, { error: "too_many" }, { "Retry-After": "600" });
const set = (secret: string | undefined): secret is string => (secret ?? "").length >= MIN_SECRET_LENGTH;

async function website(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { Allow: "POST" });
  // One answer for every refusal here; the log says which.
  const refuse = (why: string) => {
    deps.log(`[lead-intake] website refused: ${why}`);
    return unauthorized();
  };
  if (!set(deps.websiteSecret)) return refuse("secret_not_set");
  const given = /^t=([0-9]{1,12}),v1=([0-9a-f]{64})$/.exec(req.headers.get(SIGNATURE_HEADER)?.trim() ?? "");
  if (given === null) return refuse("no_signature");
  const t = Number(given[1]);
  const now = Math.floor(deps.nowMs() / 1000);
  if (now - t > MAX_AGE_S || t - now > MAX_SKEW_S) return refuse("time");
  const body = await readBody(req, MAX_WEBSITE_BYTES);
  if (body === null) return tooLarge();
  if (!(await sameSecret(given[2], await hmacHex(deps.websiteSecret, signedBytes(t, body))))) return refuse("signature");

  const value = parse(body);
  if (value === null) return json(400, { error: "not_json" });
  const read = websiteLead(value);
  if ("wrong" in read) {
    deps.log(`[lead-intake] website invalid: ${read.wrong.join(",")}`);
    return json(400, { error: "invalid", fields: read.wrong });
  }
  const answer = await deps.receiveWebsite(read.deliveryId, hex(await crypto.subtle.digest("SHA-256", body)), read.lead);
  deps.log(`[lead-intake] website ${answer}`);
  if (answer === "limited") return limited();
  // The website used one id for two forms: it must know, or a lead would be lost.
  if (answer === "reused") return json(409, { error: "delivery_id_used" });
  return json(202, { ok: true });
}

async function metaHandshake(req: Request, deps: Deps): Promise<Response> {
  const query = new URL(req.url).searchParams;
  const challenge = query.get("hub.challenge") ?? "";
  const ok = set(deps.metaVerifyToken) && query.get("hub.mode") === "subscribe" && /^[A-Za-z0-9_-]{1,200}$/.test(challenge) &&
    (await sameSecret(query.get("hub.verify_token") ?? "", deps.metaVerifyToken));
  if (!ok) return json(403, { error: "forbidden" });
  return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
}

async function meta(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "GET") return await metaHandshake(req, deps);
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { Allow: "GET, POST" });
  const given = /^sha256=([0-9a-f]{64})$/.exec(req.headers.get(META_SIGNATURE_HEADER)?.trim() ?? "");
  if (deps.metaPageIds.length === 0) deps.log("[lead-intake] meta refused: page_ids_not_set");
  if (!set(deps.metaAppSecret) || deps.metaPageIds.length === 0 || given === null) return unauthorized();
  const body = await readBody(req, MAX_META_BYTES);
  if (body === null) return tooLarge();
  if (!(await sameSecret(given[1], await hmacHex(deps.metaAppSecret, body)))) {
    deps.log("[lead-intake] meta refused: signature");
    return unauthorized();
  }
  const value = parse(body);
  if (value === null) return json(400, { error: "not_json" });
  const ids = metaLeadIds(value, deps.metaPageIds);
  if (ids.length > 0 && (await deps.receiveMeta(ids)) === "limited") {
    deps.log("[lead-intake] meta limited");
    return limited();
  }
  const again = deps.meta ? await fetchMetaLeads(deps.meta, deps) : 0;
  deps.log(`[lead-intake] meta: ${ids.length} announced, ${again} to try again`);
  // The ids are kept. A 503 makes Meta send the delivery again, and with it the fetch is tried again.
  return again > 0 ? json(503, { error: "unavailable" }) : json(200, { ok: true });
}

/** Fetches the leads that wait, this delivery's and older ones. Returns how many are worth another try soon. */
async function fetchMetaLeads(client: MetaLeads, deps: Deps): Promise<number> {
  const until = deps.nowMs() + META_FETCH_MS;
  const waiting = await deps.metaToFetch();
  let again = waiting.length >= META_FETCH_MAX ? 1 : 0;
  for (const id of waiting) {
    if (deps.nowMs() >= until) return again + 1;
    const result = await client.fetchLead(id);
    let error = result.ok ? null : result.detail;
    let counts = !result.ok && !result.retry;
    if (result.ok) {
      try {
        await deps.storeMeta(id, result.lead, null, false);
      } catch {
        // One lead the database does not take must not hold up the others. If the database itself is away, noting
        // it below fails too and ends the run.
        error = "not_stored";
        counts = true;
      }
    }
    if (error !== null) {
      deps.log(`[lead-intake] meta lead not read: ${error}`);
      await deps.storeMeta(id, null, error, counts);
      if (!counts) again += 1;
    }
  }
  return again;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const route = new URL(req.url).pathname.split("/").filter(Boolean).at(-1);
  try {
    if (route === "website") return await website(req, deps);
    if (route === "meta") return await meta(req, deps);
    return json(404, { error: "not_found" });
  } catch {
    // Never the error's message: a database error can repeat the lead.
    deps.log(`[lead-intake] ${route} failed`);
    return json(503, { error: "unavailable" });
  }
}
