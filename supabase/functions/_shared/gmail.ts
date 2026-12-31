// Gmail API email provider (QUESTIONS Q-03: the second choice since 28 Dec 2026, see brevo.ts): mail goes out from
// one dedicated Workspace mailbox (e.g. notifications@kigantoglobal.com) with that mailbox's own OAuth
// refresh token. No domain-wide delegation: the token can only send as that one mailbox.
//
//   token  POST https://oauth2.googleapis.com/token (grant_type=refresh_token). The access token is
//          kept in memory until shortly before it expires; one refresh at a time (parallel sends share it).
//   send   POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send with {raw}: the RFC 2822
//          message (From, To, Subject, text and HTML parts with the deep link), base64url.
//   scope  https://www.googleapis.com/auth/gmail.send only.
//
// Outcomes (SendResult): a 401 on send drops the cached token and tries once more with a fresh one;
// 429, 5xx, Gmail's 403 rate-limit reasons, timeouts and network errors are retryable (dispatch's SQL
// backoff and cap apply: 4 tries); anything else fails. A refresh token Google refuses (invalid_grant:
// revoked, expired, or the mailbox password changed) fails at once with detail token_invalid_grant.
// Tokens and response bodies are never logged or returned: details are short codes only.
//
// Duplicates: the Gmail API has no idempotency key. Each message gets a deterministic Message-ID built
// from the idempotency key, so a resend after a run that died between sending and reporting is the same
// message id (mail clients thread it together) and can be traced; see the report's at-least-once note.

import { type EmailMessage, type EmailProvider } from "./email.ts";
import { type FetchLike, fromStatus, SEND_TIMEOUT_MS, type SendResult } from "./http.ts";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
/** Refresh this many seconds before Google's expiry, so a token never expires mid-send. */
export const TOKEN_EXPIRY_MARGIN_S = 60;

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  /** "Kiganto OS <notifications@kigantoglobal.com>" or a bare address; must be the mailbox itself. */
  from: string;
  fetch: FetchLike;
  nowMs?: () => number;
}

type Raw = { status: number; body: unknown };

/** POST with a timeout, reading the JSON body (needed for the token and Gmail's error reason). */
async function request(fetchFn: FetchLike, url: string, init: RequestInit): Promise<Raw | SendResult> {
  try {
    const res = await fetchFn(url, { ...init, method: "POST", redirect: "error", signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return { ok: false, retry: true, detail: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network" };
  }
}

const RATE_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded"]);

/** Gmail answers some quota errors with 403 and a reason instead of 429. */
function rateLimited(body: unknown): boolean {
  const error = (body as { error?: { status?: unknown; errors?: { reason?: unknown }[] } } | null)?.error;
  if (!error) return false;
  if (error.status === "RESOURCE_EXHAUSTED") return true;
  return Array.isArray(error.errors) && error.errors.some((e) => typeof e?.reason === "string" && RATE_REASONS.has(e.reason));
}

export function createGmailProvider(config: GmailConfig): EmailProvider {
  const now = config.nowMs ?? (() => Date.now());
  let cached: { token: string; expiresAtMs: number } | null = null;
  let pending: Promise<{ token: string } | SendResult> | null = null;

  async function refresh(): Promise<{ token: string } | SendResult> {
    const res = await request(config.fetch, GOOGLE_TOKEN_URL, {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
      }).toString(),
    });
    if (!("status" in res)) return res;
    const body = res.body as { access_token?: unknown; expires_in?: unknown; error?: unknown } | null;
    if (res.status === 200 && typeof body?.access_token === "string" && body.access_token.length > 0) {
      const lifetime = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 3600;
      cached = { token: body.access_token, expiresAtMs: now() + Math.max(0, lifetime - TOKEN_EXPIRY_MARGIN_S) * 1000 };
      return { token: body.access_token };
    }
    const outcome = fromStatus(res.status === 200 ? 502 : res.status); // 200 without a token: Google's fault
    // Google's OAuth error codes (invalid_grant, invalid_client, ...) are safe, short and useful to IT.
    const code = typeof body?.error === "string" && /^[a-z_]{1,40}$/.test(body.error) ? body.error : `http_${res.status}`;
    return { ok: false, retry: outcome.retry, detail: `token_${code}` };
  }

  function accessToken(): Promise<{ token: string } | SendResult> {
    if (cached && now() < cached.expiresAtMs) return Promise.resolve({ token: cached.token });
    pending ??= refresh().finally(() => {
      pending = null;
    });
    return pending;
  }

  return {
    name: "gmail",
    async send(message: EmailMessage): Promise<SendResult> {
      const raw = buildRawMessage(message, config.from, new Date(now()));
      if (raw === null) return { ok: false, retry: false, detail: "bad_address" };
      for (let round = 0; round < 2; round += 1) {
        const t = await accessToken();
        if (!("token" in t)) return t;
        const res = await request(config.fetch, GMAIL_SEND_URL, {
          headers: { Authorization: `Bearer ${t.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ raw }),
        });
        if (!("status" in res)) return res;
        if (res.status === 401 && round === 0) {
          // Revoked or expired early: drop it (unless a parallel send already replaced it) and refresh once.
          if (cached?.token === t.token) cached = null;
          continue;
        }
        if (res.status === 403 && rateLimited(res.body)) return { ok: false, retry: true, detail: "http_403_rate" };
        return fromStatus(res.status);
      }
      return { ok: false, retry: false, detail: "http_401" }; // not reached: the second 401 returns above
    },
  };
}

// ---- RFC 2822 / MIME message -------------------------------------------------------------------------

const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

/** "Name <addr>" or "addr"; the address, or null when it is not a plain, single address. */
export function parseMailbox(value: string): { name: string | null; address: string } | null {
  if (/[\r\n\0]/.test(value)) return null;
  const m = /^\s*(?:"?([^"<>]*?)"?\s*)?<([^<>\s]+)>\s*$/.exec(value);
  const name = m ? (m[1] ?? "").trim() || null : null;
  const address = m ? m[2] : value.trim();
  return ADDRESS.test(address) ? { name, address } : null;
}

function utf8Base64(text: string): string {
  let binary = "";
  for (const b of new TextEncoder().encode(text)) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** RFC 2047 encoded words (UTF-8, B), at most 45 input bytes each so no word passes 75 characters. */
export function encodeHeaderWords(text: string): string {
  const words: string[] = [];
  let chunk = "";
  let bytes = 0;
  for (const ch of text) {
    const n = new TextEncoder().encode(ch).length;
    if (bytes + n > 45 && chunk) {
      words.push(`=?UTF-8?B?${utf8Base64(chunk)}?=`);
      chunk = "";
      bytes = 0;
    }
    chunk += ch;
    bytes += n;
  }
  if (chunk || words.length === 0) words.push(`=?UTF-8?B?${utf8Base64(chunk)}?=`);
  return words.join("\r\n ");
}

function base64Lines(text: string): string {
  return utf8Base64(text).replace(/.{1,76}/g, (line) => `${line}\r\n`);
}

/** The Message-ID for an idempotency key, e.g. <notification-<uuid>-email@kigantoglobal.com>. */
export function messageIdFor(idempotencyKey: string, fromAddress: string): string {
  const local = idempotencyKey.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 120) || "message";
  return `<${local}@${fromAddress.split("@")[1]}>`;
}

/**
 * The whole message, base64url (with padding, as Google's own libraries send it), or null when the
 * sender or recipient is not one plain address (no header injection).
 */
export function buildRawMessage(m: EmailMessage, from: string, date: Date): string | null {
  const sender = parseMailbox(from);
  const to = parseMailbox(m.to);
  if (!sender || !to || to.name !== null) return null;
  const boundary = `kiganto-${m.idempotencyKey.replace(/[^A-Za-z0-9]/g, "").slice(0, 40) || "part"}`;
  const fromHeader = sender.name ? `${encodeHeaderWords(sender.name)} <${sender.address}>` : sender.address;
  const lines = [
    `From: ${fromHeader}`,
    `To: ${to.address}`,
    `Subject: ${encodeHeaderWords(m.subject.replace(/[\r\n]+/g, " "))}`,
    `Date: ${date.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: ${messageIdFor(m.idempotencyKey, sender.address)}`,
    "MIME-Version: 1.0",
    "Auto-Submitted: auto-generated",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(m.text),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(m.html),
    `--${boundary}--`,
    "",
  ];
  return utf8Base64(lines.join("\r\n")).replace(/\+/g, "-").replace(/\//g, "_");
}

// ---- Bounces (later, optional) --------------------------------------------------------------------------
// Bounce reading is a later, optional step (with Brevo, email-webhook does it). It needs a second scope on the same mailbox,
// https://www.googleapis.com/auth/gmail.readonly, which this provider never asks for. The hook is this
// interface: a reader lists the delivery-status notifications (from mailer-daemon) that arrived since the
// last run, takes the original Message-ID from each, and maps it back with notificationIdFromMessageId().
// A later task would then record the bounce (e.g. email_detail 'bounced' and a sync_runs row) and stop
// emailing that address. Nothing in dispatch or digest calls it yet.
export interface BounceReader {
  readBounces(sinceMs: number): Promise<{ notificationId: string; kind: "notification" | "digest"; reason: string }[]>;
}

/** The notification id inside a Message-ID made by messageIdFor(), or null. */
export function notificationIdFromMessageId(
  messageId: string,
): { notificationId: string; kind: "notification" | "digest" } | null {
  const m = /^<?(notification|digest)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-email@[^<>\s]+>?$/i
    .exec(messageId.trim());
  return m ? { kind: m[1].toLowerCase() as "notification" | "digest", notificationId: m[2].toLowerCase() } : null;
}
