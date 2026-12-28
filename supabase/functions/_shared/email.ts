// Email providers (docs/08 Email, QUESTIONS Q-03). The provider is chosen in config.ts (EMAIL_PROVIDER):
//   brevo   the user's choice (28 Dec 2026): Brevo's transactional email API (brevo.ts)
//   gmail   Gmail API from one Workspace mailbox (gmail.ts)
//   resend  POST https://api.resend.com/emails
//   mock    records the message; used in tests and whenever live email is not configured (the default)
//
// Every message carries an idempotency key (notification id + channel). Resend keeps it for 24 hours,
// so a retry after a timeout, or after a run that died between sending and reporting, is not sent twice.
// Brevo keeps it for 30 minutes (the four tries take about 21). Gmail has no such key; gmail.ts turns it into a
// stable Message-ID instead.

import { type FetchLike, fromStatus, post, type SendResult } from "./http.ts";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}

export interface EmailProvider {
  readonly name: "brevo" | "gmail" | "resend" | "mock";
  send(message: EmailMessage): Promise<SendResult>;
}

export const RESEND_URL = "https://api.resend.com/emails";

export function createResendProvider(config: { apiKey: string; from: string; fetch: FetchLike }): EmailProvider {
  return {
    name: "resend",
    async send(message) {
      const res = await post(config.fetch, RESEND_URL, {
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": message.idempotencyKey,
        },
        body: JSON.stringify({
          from: config.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      });
      if (!("status" in res)) return res;
      // 409: the same key is still being processed (or reused with another body); try again later.
      if (res.status === 409) return { ok: false, retry: true, detail: "http_409" };
      return fromStatus(res.status);
    },
  };
}

export function createMockEmailProvider(): EmailProvider & { sent: EmailMessage[] } {
  const sent: EmailMessage[] = [];
  return {
    name: "mock",
    sent,
    send(message) {
      sent.push(message);
      return Promise.resolve({ ok: true, retry: false, detail: "mock" });
    },
  };
}
