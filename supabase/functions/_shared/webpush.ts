// Web Push with VAPID (docs/07 §1, docs/08 Web Push), using only WebCrypto: no dependency (G-18).
//   RFC 8291  message encryption (aes128gcm content coding, RFC 8188)
//   RFC 8292  VAPID: an ES256 JWT for the push service's origin, sent as "vapid t=<jwt>, k=<public key>"
// Payloads carry the title and the deep link only (backend-engineer rule), so nothing else of the
// notification reaches the push service.
//
// Push endpoints come from browsers, through push_subscriptions rows their owner writes. They are only
// called when they are https on a known push service host (PUSH_HOSTS); any other endpoint is treated
// as gone and expired, so a stored endpoint cannot make the function call an arbitrary address.

import { concat, decode, encode } from "./base64url.ts";
import { type FetchLike, fromStatus, post, type SendResult } from "./http.ts";

export interface PushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushMessage {
  title: string;
  /** Deep link inside the panel, e.g. /tasks/KG-1001?thread=... */
  url: string;
}

export interface PushOptions {
  /** Replaces an undelivered message with the same topic at the push service (max 32 url-safe chars). */
  topic: string;
  urgency: "very-low" | "low" | "normal" | "high";
  ttlSeconds: number;
}

export interface PushResult extends SendResult {
  /** Endpoints the push service says are gone (404, 410) or that are not allowed. */
  gone: string[];
}

export interface PushSender {
  readonly name: "web_push" | "mock";
  send(subscriptions: PushSubscription[], message: PushMessage, options: PushOptions): Promise<PushResult>;
}

export interface VapidConfig {
  /** Uncompressed P-256 public key, base64url (65 bytes). */
  publicKey: string;
  /** P-256 private key d, base64url (32 bytes). */
  privateKey: string;
  /** mailto: or https: contact for the push services (RFC 8292 §2.1). */
  subject: string;
}

/** Push service hosts (and their subdomains) that endpoints may point at. */
export const PUSH_HOSTS: readonly string[] = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

export function endpointAllowed(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

const enc = new TextEncoder();
const bs = (u: Uint8Array): BufferSource => u as unknown as BufferSource;

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", bs(ikm), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: bs(salt), info: bs(info) },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/** Imports a raw P-256 private key d with its uncompressed public key, for ECDH or ECDSA. */
export async function importP256Private(
  publicKey: Uint8Array,
  privateKey: Uint8Array,
  algorithm: "ECDH" | "ECDSA",
): Promise<CryptoKey> {
  if (publicKey.length !== 65 || publicKey[0] !== 4 || privateKey.length !== 32) {
    throw new Error("not a P-256 key pair");
  }
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: encode(publicKey.slice(1, 33)),
    y: encode(publicKey.slice(33, 65)),
    d: encode(privateKey),
    ext: false,
  };
  return await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: algorithm, namedCurve: "P-256" },
    false,
    algorithm === "ECDH" ? ["deriveBits"] : ["sign"],
  );
}

/**
 * RFC 8291 §3.4 and RFC 8188: one record, no padding. `salt` and `serverKeys` are for the RFC test
 * vector; in use both are fresh per message.
 */
export async function encryptPayload(
  plaintext: Uint8Array,
  uaPublicB64: string,
  authSecretB64: string,
  testOnly: { salt?: Uint8Array; serverKeys?: { publicKey: Uint8Array; privateKey: Uint8Array } } = {},
): Promise<Uint8Array> {
  const uaPublic = decode(uaPublicB64);
  const authSecret = decode(authSecretB64);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("bad p256dh key");
  if (authSecret.length !== 16) throw new Error("bad auth secret");

  let asPublic: Uint8Array;
  let asPrivate: CryptoKey;
  if (testOnly.serverKeys) {
    asPublic = testOnly.serverKeys.publicKey;
    asPrivate = await importP256Private(asPublic, testOnly.serverKeys.privateKey, "ECDH");
  } else {
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
    asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    asPrivate = pair.privateKey;
  }
  const uaKey = await crypto.subtle.importKey("raw", bs(uaPublic), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey } as EcdhKeyDeriveParams, asPrivate, 256),
  );

  const keyInfo = concat(enc.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const salt = testOnly.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", bs(cek), "AES-GCM", false, ["encrypt"]);
  const record = concat(plaintext, new Uint8Array([2])); // 0x02: last record, no padding
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: bs(nonce), tagLength: 128 }, aesKey, bs(record)),
  );

  const rs = 4096;
  const header = new Uint8Array(16 + 4 + 1);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, rs);
  header[20] = asPublic.length;
  return concat(header, asPublic, ciphertext);
}

/** RFC 8292 §2 and §3: the Authorization header value for one endpoint. Valid for 12 hours. */
export async function vapidAuthorization(endpoint: string, vapid: VapidConfig, nowSeconds: number): Promise<string> {
  const audience = new URL(endpoint).origin;
  const header = encode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = encode(enc.encode(JSON.stringify({ aud: audience, exp: nowSeconds + 12 * 3600, sub: vapid.subject })));
  const signingInput = `${header}.${claims}`;
  const key = await importP256Private(decode(vapid.publicKey), decode(vapid.privateKey), "ECDSA");
  // WebCrypto gives the raw r || s form (64 bytes) that JWS ES256 uses.
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, bs(enc.encode(signingInput))),
  );
  return `vapid t=${signingInput}.${encode(signature)}, k=${vapid.publicKey}`;
}

/** The real sender: one POST per subscription. Sent if any device took it. */
export function createWebPushSender(config: {
  vapid: VapidConfig;
  fetch: FetchLike;
  nowSeconds?: () => number;
}): PushSender {
  const nowSeconds = config.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  return {
    name: "web_push",
    async send(subscriptions, message, options) {
      const gone: string[] = [];
      const payload = enc.encode(JSON.stringify({ title: message.title, url: message.url }));
      let delivered = 0;
      let retryable: string | null = null;
      let failed: string | null = null;
      for (const sub of subscriptions) {
        if (!endpointAllowed(sub.endpoint)) {
          gone.push(sub.endpoint);
          continue;
        }
        let body: Uint8Array;
        let authorization: string;
        try {
          body = await encryptPayload(payload, sub.p256dh, sub.auth);
          authorization = await vapidAuthorization(sub.endpoint, config.vapid, nowSeconds());
        } catch {
          gone.push(sub.endpoint); // keys the browser gave cannot be used: the subscription is broken
          continue;
        }
        const res = await post(config.fetch, sub.endpoint, {
          headers: {
            Authorization: authorization,
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: String(options.ttlSeconds),
            Urgency: options.urgency,
            Topic: options.topic,
          },
          body: bs(body),
        });
        if (!("status" in res)) {
          retryable = res.detail;
          continue;
        }
        if (res.status === 404 || res.status === 410) {
          gone.push(sub.endpoint);
          continue;
        }
        const outcome = fromStatus(res.status);
        if (outcome.ok) delivered += 1;
        else if (outcome.retry) retryable = outcome.detail;
        else failed = outcome.detail;
      }
      if (delivered > 0) return { ok: true, retry: false, detail: null, gone };
      if (retryable) return { ok: false, retry: true, detail: retryable, gone };
      if (failed) return { ok: false, retry: false, detail: failed, gone };
      return { ok: false, retry: false, detail: "no_device", gone };
    },
  };
}

/** Records what would be sent. Used in tests and whenever live push is not configured. */
export function createMockPushSender(): PushSender & {
  sent: { subscriptions: PushSubscription[]; message: PushMessage; options: PushOptions }[];
} {
  const sent: { subscriptions: PushSubscription[]; message: PushMessage; options: PushOptions }[] = [];
  return {
    name: "mock",
    sent,
    send(subscriptions, message, options) {
      sent.push({ subscriptions, message, options });
      return Promise.resolve({ ok: true, retry: false, detail: "mock", gone: [] });
    },
  };
}
