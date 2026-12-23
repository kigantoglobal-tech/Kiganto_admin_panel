// Which channel adapters a run uses. Live sends only when LIVE_CALLS=1 (backend-engineer rule; never set
// in tests or CI) and the channel's secrets are all present; otherwise the mock adapter, which sends
// nothing and stamps the row with detail 'mock'. Secrets come from the function's environment
// (supabase secrets set), never from code (G-06):
//   LIVE_CALLS          1 to send for real (staging and production only)
//   APP_URL             the panel's address, for the links in emails (e.g. https://os.kigantoglobal.com)
//   EMAIL_PROVIDER      gmail | resend | mock. Unset or anything else: mock (TODO(Q-03))
//   EMAIL_FROM          sender, e.g. "Kiganto OS <notifications@kigantoglobal.com>" (for gmail: that mailbox)
//   GMAIL_CLIENT_ID     Gmail (Q-03 option B): the OAuth client of the Google Cloud project
//   GMAIL_CLIENT_SECRET
//   GMAIL_REFRESH_TOKEN the sending mailbox's refresh token, scope gmail.send only
//   RESEND_API_KEY      Resend API key (Q-03 option A)
//   VAPID_PUBLIC_KEY    Web Push key pair, base64url (one pair per environment, docs/07 §5)
//   VAPID_PRIVATE_KEY
//   VAPID_SUBJECT       mailto: contact for the push services, e.g. mailto:it@kigantoglobal.com
// WhatsApp is always the mock until P3 (Q-27).

import { createMockEmailProvider, createResendProvider, type EmailProvider } from "./email.ts";
import { createGmailProvider } from "./gmail.ts";
import type { FetchLike } from "./http.ts";
import { createMockPushSender, createWebPushSender, type PushSender } from "./webpush.ts";
import { createMockWhatsAppSender, type WhatsAppSender } from "./whatsapp.ts";

export interface Channels {
  push: PushSender;
  email: EmailProvider;
  whatsapp: WhatsAppSender;
  appUrl: string;
}

/** Used for links when APP_URL is not set; such links are only ever "sent" by the mock adapter. */
export const PLACEHOLDER_APP_URL = "http://localhost:3000";

function validAppUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}

export function channelsFromEnv(env: (name: string) => string | undefined, fetchFn: FetchLike): Channels {
  const live = env("LIVE_CALLS") === "1";
  const appUrl = validAppUrl(env("APP_URL"));

  const email = emailFromEnv(env, fetchFn, live && appUrl !== null);

  const publicKey = env("VAPID_PUBLIC_KEY");
  const privateKey = env("VAPID_PRIVATE_KEY");
  const subject = env("VAPID_SUBJECT");
  const push = live && publicKey && privateKey && subject && /^(mailto:|https:)/.test(subject)
    ? createWebPushSender({ vapid: { publicKey, privateKey, subject }, fetch: fetchFn })
    : createMockPushSender();

  return { push, email, whatsapp: createMockWhatsAppSender(), appUrl: appUrl ?? PLACEHOLDER_APP_URL };
}

/** The provider EMAIL_PROVIDER names, when live and all its secrets are set; else the mock. */
function emailFromEnv(env: (name: string) => string | undefined, fetchFn: FetchLike, live: boolean): EmailProvider {
  const from = env("EMAIL_FROM");
  if (!live || !from) return createMockEmailProvider();
  const provider = env("EMAIL_PROVIDER");
  if (provider === "gmail") {
    const clientId = env("GMAIL_CLIENT_ID");
    const clientSecret = env("GMAIL_CLIENT_SECRET");
    const refreshToken = env("GMAIL_REFRESH_TOKEN");
    return clientId && clientSecret && refreshToken
      ? createGmailProvider({ clientId, clientSecret, refreshToken, from, fetch: fetchFn })
      : createMockEmailProvider();
  }
  if (provider === "resend") {
    const apiKey = env("RESEND_API_KEY");
    return apiKey ? createResendProvider({ apiKey, from, fetch: fetchFn }) : createMockEmailProvider();
  }
  return createMockEmailProvider();
}
