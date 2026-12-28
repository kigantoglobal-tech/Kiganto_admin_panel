// Which channel adapters a run uses. A channel has an adapter only when it can really send: LIVE_CALLS=1
// (backend-engineer rule; never set in tests or CI), an https APP_URL, and all of the channel's secrets.
// Otherwise the channel is null (provider off): dispatch does not claim it, and the database records
// every send that falls due on it as provider_off, never as sent (QA D1). The mock adapters are for tests
// only; this file does not import them. Secrets come from the function's environment (supabase secrets
// set), never from code (G-06):
//   LIVE_CALLS          1 to send for real (staging and production only)
//   APP_URL             the panel's address, https, for the links (e.g. https://os.kigantoglobal.com)
//   EMAIL_PROVIDER      brevo (Q-03, the user's choice) | gmail | resend. Unset or anything else: email is off
//   EMAIL_FROM          sender, e.g. "Kiganto OS <notifications@kigantoglobal.com>" (for gmail: that mailbox)
//   EMAIL_DAILY_LIMIT   emails in 24 hours the provider's plan allows, or "none". Unset: 300 with brevo (its free
//                       plan), no limit with the others. The database holds what is over it, critical ones last
//   BREVO_API_KEY       Brevo API key
//   GMAIL_CLIENT_ID     Gmail: the OAuth client of the Google Cloud project
//   GMAIL_CLIENT_SECRET
//   GMAIL_REFRESH_TOKEN the sending mailbox's refresh token, scope gmail.send only
//   RESEND_API_KEY      Resend API key
//   VAPID_PUBLIC_KEY    Web Push key pair, base64url (one pair per environment, docs/07 §5)
//   VAPID_PRIVATE_KEY
//   VAPID_SUBJECT       mailto: contact for the push services, e.g. mailto:it@example.com
// WhatsApp for staff is off (TODO(Q-27)). Client reports have their own sender, with its token in Vault: whatsapp.ts.

import { BREVO_FREE_DAILY_LIMIT, createBrevoProvider } from "./brevo.ts";
import { createResendProvider, type EmailProvider } from "./email.ts";
import { createGmailProvider } from "./gmail.ts";
import type { FetchLike } from "./http.ts";
import { createWebPushSender, type PushSender } from "./webpush.ts";
import type { WhatsAppSender } from "./whatsapp.ts";

export type ChannelName = "push" | "email" | "whatsapp";

export interface Channels {
  push: PushSender | null;
  email: EmailProvider | null;
  whatsapp: WhatsAppSender | null;
  /** The https origin of the panel; null when APP_URL is missing or not https (then every channel is off). */
  appUrl: string | null;
  /** Emails in 24 hours the provider's plan allows; null: no limit we know of. */
  emailDailyLimit: number | null;
}

/** The channels that have an adapter, in the order dispatch_claim takes them. */
export function liveChannels(channels: Pick<Channels, "push" | "email" | "whatsapp">): ChannelName[] {
  const out: ChannelName[] = [];
  if (channels.push) out.push("push");
  if (channels.email) out.push("email");
  if (channels.whatsapp) out.push("whatsapp");
  return out;
}

function validAppUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

export function channelsFromEnv(env: (name: string) => string | undefined, fetchFn: FetchLike): Channels {
  const appUrl = validAppUrl(env("APP_URL"));
  if (env("LIVE_CALLS") !== "1" || appUrl === null) {
    return { push: null, email: null, whatsapp: null, appUrl, emailDailyLimit: null };
  }
  const publicKey = env("VAPID_PUBLIC_KEY");
  const privateKey = env("VAPID_PRIVATE_KEY");
  const subject = env("VAPID_SUBJECT");
  const push = publicKey && privateKey && subject && /^(mailto:|https:)/.test(subject)
    ? createWebPushSender({ vapid: { publicKey, privateKey, subject }, fetch: fetchFn })
    : null;
  const email = emailFromEnv(env, fetchFn);
  return { push, email, whatsapp: null, appUrl, emailDailyLimit: dailyLimit(env("EMAIL_DAILY_LIMIT"), email) };
}

/** A number we cannot read counts as not set: with Brevo the small limit, so that nothing is lost over it. */
function dailyLimit(value: string | undefined, email: EmailProvider | null): number | null {
  const said = (value ?? "").trim().toLowerCase();
  if (email === null || said === "none") return null;
  if (/^[1-9]\d{0,7}$/.test(said)) return Number(said);
  return email.name === "brevo" ? BREVO_FREE_DAILY_LIMIT : null;
}

/** The provider EMAIL_PROVIDER names, when all its secrets are set; else null (email off). */
function emailFromEnv(env: (name: string) => string | undefined, fetchFn: FetchLike): EmailProvider | null {
  const from = env("EMAIL_FROM");
  if (!from) return null;
  const provider = env("EMAIL_PROVIDER");
  if (provider === "brevo") {
    const apiKey = env("BREVO_API_KEY");
    return apiKey ? createBrevoProvider({ apiKey, from, fetch: fetchFn }) : null;
  }
  if (provider === "gmail") {
    const clientId = env("GMAIL_CLIENT_ID");
    const clientSecret = env("GMAIL_CLIENT_SECRET");
    const refreshToken = env("GMAIL_REFRESH_TOKEN");
    return clientId && clientSecret && refreshToken
      ? createGmailProvider({ clientId, clientSecret, refreshToken, from, fetch: fetchFn })
      : null;
  }
  if (provider === "resend") {
    const apiKey = env("RESEND_API_KEY");
    return apiKey ? createResendProvider({ apiKey, from, fetch: fetchFn }) : null;
  }
  return null;
}
