// WhatsApp (docs/08 WhatsApp Cloud API): critical items to staff who opted in, with approved utility
// templates. Mock only until P3 (Q-27: the number and templates are not approved yet), so nothing is
// ever sent; the dispatch run stamps whatsapp_sent_at with detail 'mock'.
// TODO(Q-27): P3-T09 adds the Cloud API sender behind this interface.

import type { SendResult } from "./http.ts";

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
