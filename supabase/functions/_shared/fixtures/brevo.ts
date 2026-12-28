// Brevo's answers and webhook events as its documentation shows them (developers.brevo.com: reference/send-transac-email,
// docs/how-it-works, docs/transactional-webhooks; read 28 Dec 2026), with made-up ids and addresses (G-12, G-13). No
// Brevo account was asked: the texts marked "wording" are not in the documentation, only their code is.

export const ACCEPTED = { status: 201, body: { messageId: "<202612281200.5787683@smtp-relay.example.test>" } };
export const DUPLICATE = { status: 400, body: { code: "duplicate_parameter", message: "Parameter value already exists" } };
export const NO_CREDITS = { status: 402, body: { code: "not_enough_credits", message: "Insufficient credits to complete the request" } };
export const WRONG_KEY = { status: 401, body: { code: "unauthorized", message: "Key not found" } }; // wording
export const UNKNOWN_IP = {
  status: 401,
  body: { code: "unauthorized", message: "We have detected you are using an unrecognised IP address 192.0.2.10." }, // wording
};
export const BAD_SENDER = {
  status: 400,
  body: { code: "invalid_parameter", message: "The sender os@kigantoglobal.test is not valid" }, // wording
};
export const NOT_ACTIVATED = { status: 403, body: { code: "account_under_validation", message: "Account is pending validation" } };
export const DOMAIN_NOT_READY = { status: 400, body: { code: "DNS records not properly configured", message: "Check the DNS records" } };
export const TOO_MANY = { status: 429, body: { code: "too_many_requests", message: "Rate limit exceeded" } }; // wording

/** One event of a transactional webhook. */
export function event(name: string, custom: string | null, email = "asha.test@kigantoglobal.test"): Record<string, unknown> {
  return {
    event: name,
    email,
    id: 26224,
    date: "2026-12-28 13:00:00",
    ts: 1798459200,
    "message-id": "202612281200.5787683@smtp-relay.example.test",
    ts_event: 1798459200,
    subject: "A made-up subject",
    ...(custom === null ? {} : { "X-Mailin-custom": custom }),
    template_id: 0,
    tags: [],
    reason: "550 5.1.1 made-up reason",
    ts_epoch: 1798459200000,
  };
}
