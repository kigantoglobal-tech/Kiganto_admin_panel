// WhatsApp (docs/08 WhatsApp Cloud API): critical items to staff who opted in, with approved utility
// templates. Off until P3 (Q-27: the number and templates are not approved yet): config.ts gives no
// WhatsApp adapter, so dispatch never claims WhatsApp and the database records due WhatsApp sends as
// provider_off. The mock below is for tests only.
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
