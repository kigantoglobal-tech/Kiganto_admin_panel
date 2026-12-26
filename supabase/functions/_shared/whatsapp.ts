// WhatsApp (docs/08 WhatsApp Cloud API). Two uses, both only for people who opted in and only with templates that
// WhatsApp approved:
//   client reports (P3-T09)  createCloudSender below, used by daily-client-report. Its token is in Vault (integ_whatsapp).
//   critical items to staff  not built yet: config.ts gives dispatch no WhatsApp adapter, so it never claims WhatsApp
//                            and the database records due WhatsApp sends as provider_off. WhatsAppSender is its
//                            interface. TODO(Q-27): the number and the templates.
// The mocks are for tests only.

import { type FetchLike, fromStatus, SEND_TIMEOUT_MS, type SendResult } from "./http.ts";
import type { Secret } from "./vault.ts";

export interface WhatsAppMessage {
  /** The person's work phone (people.work_phone). */
  to: string;
  title: string;
  /** Absolute deep link. */
  url: string;
}

export interface WhatsAppSender {
  readonly name: "mock";
  send(message: WhatsAppMessage): Promise<SendResult>;
}

export function createMockWhatsAppSender(): WhatsAppSender & { sent: WhatsAppMessage[] } {
  const sent: WhatsAppMessage[] = [];
  return {
    name: "mock",
    sent,
    send(message) {
      sent.push(message);
      return Promise.resolve({ ok: true, retry: false, detail: "mock" });
    },
  };
}

// ---- templates (Cloud API) --------------------------------------------------------------------------

export const GRAPH_VERSION = "v26.0"; // as sync-meta and sync-social

export interface TemplateMessage {
  /** Digits only, with the country code. */
  to: string;
  /** The approved template's name. */
  template: string;
  language: string;
  /** {{1}}, {{2}}, ... of its body. */
  params: string[];
}

export interface TemplateResult extends SendResult {
  /** WhatsApp's id of the message. It holds the number, so it is handed on and never logged. */
  messageId?: string;
  /** The token was refused: no use in trying the next message. */
  tokenRefused?: boolean;
}

export interface TemplateSender {
  readonly name: "whatsapp_cloud" | "mock";
  send(message: TemplateMessage): Promise<TemplateResult>;
}

/** WhatsApp refuses a parameter that is empty, or has a line break, a tab or more than 4 spaces in a row. */
export function templateText(text: string, max = 900): string {
  const line = text.replace(/[\p{Cc}\s]+/gu, " ").trim();
  return line.length === 0 ? "-" : line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** Too many messages for now (the account, one number or the app), or WhatsApp is being repaired: worth trying again. */
const LATER = new Set([4, 80007, 130429, 131056, 131016]);

/**
 * One phone number of the WhatsApp Cloud API. An error is graph.<number>, never the provider's text. A timeout, a lost
 * connection or a server error is "no_answer" and not retried: the message may have gone out, and WhatsApp cannot tell a
 * repeat. Only its own "later" numbers say that it did not.
 */
export function createCloudSender(config: { phoneNumberId: string; token: Secret; fetch: FetchLike }): TemplateSender {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(config.phoneNumberId)}/messages`;
  return {
    name: "whatsapp_cloud",
    async send(message) {
      let status: number;
      let body: { messages?: { id?: unknown }[]; error?: { code?: unknown } } | null = null;
      try {
        const res = await config.fetch(url, {
          method: "POST",
          redirect: "error",
          headers: { Authorization: `Bearer ${config.token.reveal()}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: message.to,
            type: "template",
            template: {
              name: message.template,
              language: { code: message.language },
              components: [{ type: "body", parameters: message.params.map((text) => ({ type: "text", text: templateText(text) })) }],
            },
          }),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
        status = res.status;
        body = await res.json().catch(() => null);
      } catch {
        return { ok: false, retry: false, detail: "no_answer" };
      }
      if (status >= 200 && status < 300) {
        const id = body?.messages?.[0]?.id;
        return { ok: true, retry: false, detail: null, ...(typeof id === "string" && id !== "" ? { messageId: id } : {}) };
      }
      const code = Number(body?.error?.code);
      if (LATER.has(code)) return { ok: false, retry: true, detail: `graph.${code}` };
      if (status >= 500) return { ok: false, retry: false, detail: "no_answer" };
      if (!Number.isInteger(code) || code < 1 || code > 999_999) return fromStatus(status);
      return { ok: false, retry: false, detail: `graph.${code}`, tokenRefused: code === 190 };
    },
  };
}
