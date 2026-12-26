// Reading a Meta lead (P2-T09, docs/08 "Meta lead ads"). The webhook brings only an id; the answers are read from
// the Graph API. Off unless LIVE_CALLS=1 and META_LEADS_ACCESS_TOKEN are set (../_shared/config.ts has the same
// pattern), so nothing here runs in tests, CI or on staging (G-12). The answers in the tests follow Meta's API
// reference and are not recorded: check the field names and GRAPH_VERSION on the first real connection.

import { type FetchLike, fromStatus, SEND_TIMEOUT_MS } from "../_shared/http.ts";
import { type Lead, oneLine, paragraphs } from "./text.ts";

export const GRAPH_VERSION = "v24.0";

export type MetaResult = { ok: true; lead: Lead } | { ok: false; retry: boolean; detail: string };

export interface MetaLeads {
  fetchLead(id: string): Promise<MetaResult>;
}

/** Names from an ad form: a web address or a tag in one is taken out, because the lead itself must not be lost. */
const name = (value: string, max: number) => oneLine(value.replace(/[<>]|[a-z]+:\/\/|www\./gi, " ")).slice(0, max) || null;

export function mapMetaLead(raw: unknown): Lead {
  const data = (raw ?? {}) as { field_data?: unknown; campaign_name?: unknown };
  const answers = new Map<string, string>();
  for (const field of Array.isArray(data.field_data) ? data.field_data.slice(0, 50) : []) {
    const { name: key, values } = (field ?? {}) as { name?: unknown; values?: unknown };
    if (typeof key === "string" && Array.isArray(values)) {
      answers.set(oneLine(key).slice(0, 100), values.filter((value) => typeof value === "string").join(", ").slice(0, 1000));
    }
  }
  const take = (...keys: string[]) => {
    for (const key of keys) {
      const value = answers.get(key)?.trim();
      answers.delete(key);
      if (value) return value;
    }
    return "";
  };
  const first = take("first_name");
  const last = take("last_name");
  const full = take("full_name") || `${first} ${last}`;
  const lead: Lead = {
    company_name: name(take("company_name"), 200),
    contact_name: name(full, 200),
    email: oneLine(take("email", "work_email")).slice(0, 254) || null,
    phone: oneLine(take("phone_number", "work_phone_number")).slice(0, 40) || null,
    city: name(take("city"), 120),
    source_detail: typeof data.campaign_name === "string" ? name(data.campaign_name, 200) : null,
    message: null,
    services: [],
  };
  // The form's own questions, as the prospect answered them.
  lead.message = paragraphs([...answers].map(([question, answer]) => `${question}: ${answer}`).join("\n")).slice(0, 2000) || null;
  return lead;
}

export function metaLeadsFromEnv(env: (name: string) => string | undefined, fetchFn: FetchLike): MetaLeads | null {
  const token = env("META_LEADS_ACCESS_TOKEN");
  if (env("LIVE_CALLS") !== "1" || !token) return null;
  return {
    async fetchLead(id) {
      try {
        const res = await fetchFn(`https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(id)}?fields=field_data,campaign_name`, {
          headers: { Authorization: `Bearer ${token}` },
          redirect: "error",
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS / 3),
        });
        const status = fromStatus(res.status);
        if (!status.ok) {
          await res.body?.cancel().catch(() => {});
          return { ok: false, retry: status.retry, detail: status.detail ?? "failed" };
        }
        return { ok: true, lead: mapMetaLead(await res.json()) };
      } catch (error) {
        const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
        return { ok: false, retry: true, detail: timeout ? "timeout" : "network" };
      }
    },
  };
}
