// Brevo email provider (QUESTIONS Q-03, the user's choice of 28 Dec 2026): POST https://api.brevo.com/v3/smtp/email with
// the header api-key. What Brevo's documentation says, read 28 Dec 2026 (developers.brevo.com):
//   /reference/send-transac-email                   the call; 201 (or 202) with a messageId; the error codes
//   /docs/heterogenous-versions-batch-emails        headers.idempotencyKey in the body: a UUID, kept for 30 minutes; a
//                                                   repeat is answered with duplicate_parameter and not sent again
//   /docs/how-it-works                              401 wrong key, 402 no credits, 403 not allowed, 429 too many calls
//   /docs/ip-security                               unknown IP addresses can be refused, also with a good key
//   /docs/transactional-webhooks                    bounces come later, by webhook (email-webhook), with X-Mailin-custom
//
// Outcomes (SendResult), short codes only, never Brevo's text (it can hold an address):
//   taken            2xx; also "this key was used in the last 30 minutes": then an earlier try had arrived
//   no answer        a timeout, a lost connection, 502 or 504: asked once more at once with the same key. The answer says
//                    whether the first try had arrived, so a lost answer neither loses the email nor doubles it
//   later            429, 5xx: dispatch's tries (at most 4). daily_limit (no credits left): held, costs no try
//   refused          key_refused, ip_refused, account_refused, sender_refused: a person has to act; final
//
// Tracking: each recipient carries contactPixelTrackingConsent false and removeTrackingPixel true. Brevo ignores the
// first unless that feature is on for the account, and the second below its Enterprise plan; links are still rewritten.
// "Anonymous email tracking" in the account is therefore part of the setup (docs/12 part 11).

import { type EmailMessage, type EmailProvider } from "./email.ts";
import { parseMailbox } from "./gmail.ts";
import { type FetchLike, fromStatus, SEND_TIMEOUT_MS, type SendResult } from "./http.ts";

export const BREVO_URL = "https://api.brevo.com/v3/smtp/email";
/** Emails in 24 hours on Brevo's free plan. EMAIL_DAILY_LIMIT says another number, or "none" (config.ts). */
export const BREVO_FREE_DAILY_LIMIT = 300;

type Answer = { status: number; code: string; message: string } | { lost: "timeout" | "network" };

async function ask(fetchFn: FetchLike, apiKey: string, body: string): Promise<Answer> {
  try {
    const res = await fetchFn(BREVO_URL, {
      method: "POST",
      redirect: "error",
      headers: { "api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body,
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (res.ok) {
      await res.body?.cancel().catch(() => {});
      return { status: res.status, code: "", message: "" };
    }
    const error = await res.json().catch(() => null) as { code?: unknown; message?: unknown } | null;
    const text = (value: unknown) => typeof value === "string" ? value.slice(0, 500) : "";
    return { status: res.status, code: text(error?.code), message: text(error?.message) };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return { lost: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network" };
  }
}

/** Nobody knows whether Brevo took the message. */
const unknown = (a: Answer) => "lost" in a || a.status === 502 || a.status === 504;

const refused = (detail: string): SendResult => ({ ok: false, retry: false, detail });

/** What an answer means. `again`: it is the answer to a repeat of a request that got none. */
export function outcome(a: Answer, again = false): SendResult {
  if ("lost" in a) return { ok: false, retry: true, detail: a.lost };
  const { status, code, message } = a;
  if (status >= 200 && status < 300) return { ok: true, retry: false, detail: null };
  // Only the idempotency key can be a duplicate in this call.
  if (code === "duplicate_parameter" || code === "Request already processed" || (again && code === "duplicate_request")) {
    return { ok: true, retry: false, detail: null };
  }
  if (code === "duplicate_request") return { ok: false, retry: true, detail: "duplicate_request" };
  if (status === 402 || code === "not_enough_credits" || code === "Insufficient credits") {
    return { ok: false, retry: true, detail: "daily_limit" };
  }
  if (code === "account_under_validation" || code === "permission_denied" || status === 403) return refused("account_refused");
  if (status === 401 || code === "unauthorized" || code === "Authentication failed" || code === "api-key not found") {
    return refused(/\bIP\b/i.test(message) ? "ip_refused" : "key_refused");
  }
  if (status === 400) {
    if (/^(DNS records not properly configured|DMARC policy requires domain authentication|Domain does not exist)$/.test(code)) {
      return refused("sender_refused");
    }
    if (/\bsender\b/i.test(message)) return refused("sender_refused");
  }
  return fromStatus(status);
}

/**
 * The idempotency key as the UUID Brevo asks for: always the same for one message to one address. The address belongs to
 * it, so that a report sent again to a corrected address within the 30 minutes is not taken for the first one.
 */
export async function brevoKey(message: Pick<EmailMessage, "idempotencyKey" | "to">): Promise<string> {
  const text = new TextEncoder().encode(`${message.idempotencyKey}\n${message.to}`);
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", text)).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x80; // version 8: made from a hash of our own
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Brevo fills in {{ ... }} and {% ... %} in subject and bodies: what a person typed must not be read as such. */
const plainText = (text: string) => text.replace(/\{(?=[{%#])/g, "{ ");
const plainHtml = (html: string) => html.replace(/\{(?=[{%#])/g, "&#123;");

export function createBrevoProvider(config: { apiKey: string; from: string; fetch: FetchLike }): EmailProvider {
  const sender = parseMailbox(config.from);
  return {
    name: "brevo",
    async send(message): Promise<SendResult> {
      if (!sender) return refused("sender_refused");
      const to = parseMailbox(message.to);
      if (!to || to.name !== null) return refused("bad_address");
      const body = JSON.stringify({
        sender: { email: sender.address, ...(sender.name ? { name: sender.name.slice(0, 70) } : {}) },
        to: [{ email: to.address, contactPixelTrackingConsent: false, removeTrackingPixel: true }],
        subject: plainText(message.subject.replace(/[\r\n]+/g, " ")),
        htmlContent: plainHtml(message.html),
        textContent: plainText(message.text),
        headers: { idempotencyKey: await brevoKey(message), "X-Mailin-custom": message.idempotencyKey },
      });
      const first = await ask(config.fetch, config.apiKey, body);
      if (!unknown(first)) return outcome(first);
      return outcome(await ask(config.fetch, config.apiKey, body), true);
    },
  };
}
