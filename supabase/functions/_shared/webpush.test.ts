// deno test (from supabase/functions/_shared). No network: every send goes to a fake fetch (G-12).
import { assert, assertEquals } from "@std/assert";
import { concat, decode, encode } from "./base64url.ts";
import {
  createMockPushSender,
  createWebPushSender,
  encryptPayload,
  endpointAllowed,
  importP256Private,
  type PushSubscription,
  vapidAuthorization,
} from "./webpush.ts";

// RFC 8291 Appendix A: the published example (keys, salt and result are the RFC's, not secrets).
const RFC = {
  plaintext: "V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  result:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

const bs = (u: Uint8Array): BufferSource => u as unknown as BufferSource;
const enc = new TextEncoder();

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", bs(ikm), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: bs(salt), info: bs(info) }, key, length * 8),
  );
}

/** The browser's side of RFC 8291, written out independently, to read what was sent. */
async function decryptAsBrowser(body: Uint8Array, uaPublicB64: string, uaPrivateB64: string, authB64: string) {
  const salt = body.slice(0, 16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const ciphertext = body.slice(21 + idlen);
  const uaPublic = decode(uaPublicB64);
  const uaPriv = await importP256Private(uaPublic, decode(uaPrivateB64), "ECDH");
  const asKey = await crypto.subtle.importKey("raw", bs(asPublic), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: asKey } as EcdhKeyDeriveParams, uaPriv, 256),
  );
  const ikm = await hkdf(decode(authB64), ecdh, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", bs(cek), "AES-GCM", false, ["decrypt"]);
  const padded = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bs(nonce) }, key, bs(ciphertext)));
  assertEquals(padded[padded.length - 1], 2, "last record delimiter");
  return new TextDecoder().decode(padded.slice(0, -1));
}

Deno.test("RFC 8291 Appendix A: the same keys and salt give the RFC's message, byte for byte", async () => {
  const body = await encryptPayload(decode(RFC.plaintext), RFC.uaPublic, RFC.auth, {
    salt: decode(RFC.salt),
    serverKeys: { publicKey: decode(RFC.asPublic), privateKey: decode(RFC.asPrivate) },
  });
  assertEquals(encode(body), RFC.result);
  assertEquals(
    await decryptAsBrowser(body, RFC.uaPublic, RFC.uaPrivate, RFC.auth),
    "When I grow up, I want to be a watermelon",
  );
});

Deno.test("fresh keys and salt each time: two encryptions differ and both decrypt", async () => {
  const text = enc.encode("hello");
  const a = await encryptPayload(text, RFC.uaPublic, RFC.auth);
  const b = await encryptPayload(text, RFC.uaPublic, RFC.auth);
  assert(encode(a) !== encode(b));
  assertEquals(await decryptAsBrowser(a, RFC.uaPublic, RFC.uaPrivate, RFC.auth), "hello");
  assertEquals(await decryptAsBrowser(b, RFC.uaPublic, RFC.uaPrivate, RFC.auth), "hello");
});

// A VAPID key pair made for this test only (not a credential of any environment).
async function testVapid() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return {
    config: { publicKey: encode(publicKey), privateKey: jwk.d as string, subject: "mailto:it@kigantoglobal.test" },
    verifyKey: pair.publicKey,
  };
}

Deno.test("RFC 8292: the VAPID JWT is ES256, for the endpoint's origin, at most 24 h, and verifies", async () => {
  const { config, verifyKey } = await testVapid();
  const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc123", config, 1_800_000_000);
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
  assert(m, header);
  assertEquals(m[4], config.publicKey);
  assertEquals(JSON.parse(new TextDecoder().decode(decode(m[1]))), { typ: "JWT", alg: "ES256" });
  const claims = JSON.parse(new TextDecoder().decode(decode(m[2])));
  assertEquals(claims.aud, "https://fcm.googleapis.com");
  assertEquals(claims.sub, "mailto:it@kigantoglobal.test");
  assert(claims.exp > 1_800_000_000 && claims.exp <= 1_800_000_000 + 24 * 3600);
  const signature = decode(m[3]);
  assertEquals(signature.length, 64);
  assert(
    await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifyKey, bs(signature), bs(enc.encode(`${m[1]}.${m[2]}`))),
    "signature verifies with the public key",
  );
});

Deno.test("only https endpoints on known push services are called", () => {
  assert(endpointAllowed("https://fcm.googleapis.com/fcm/send/x"));
  assert(endpointAllowed("https://updates.push.services.mozilla.com/wpush/v2/x"));
  assert(endpointAllowed("https://web.push.apple.com/x"));
  assert(endpointAllowed("https://wns2-pn1p.notify.windows.com/w/?token=x"));
  assert(!endpointAllowed("http://fcm.googleapis.com/fcm/send/x"));
  assert(!endpointAllowed("https://fcm.googleapis.com.evil.test/x"));
  assert(!endpointAllowed("https://evilfcm.googleapis.com.test/x"));
  // the suffix match needs the dot: a host that only ends with a push host's name is not that host
  assert(!endpointAllowed("https://xfcm.googleapis.com/x"));
  assert(!endpointAllowed("https://evilpush.apple.com/x"));
  assert(!endpointAllowed("https://xnotify.windows.com/x"));
  assert(!endpointAllowed("https://evil-push.services.mozilla.com/x"));
  assert(endpointAllowed("https://a.b.push.apple.com/x"), "a real subdomain is fine");
  assert(!endpointAllowed("https://user:pw@fcm.googleapis.com/x"));
  assert(!endpointAllowed("https://fcm.googleapis.com:8443/x"));
  assert(!endpointAllowed("https://127.0.0.1/x"));
  assert(!endpointAllowed("not a url"));
});

const UA = { p256dh: RFC.uaPublic, auth: RFC.auth };
function sub(endpoint: string): PushSubscription {
  return { endpoint, ...UA };
}

function fakeFetch(statuses: Record<string, number | "timeout" | "network">) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    const s = statuses[url] ?? 201;
    if (s === "timeout") return Promise.reject(new DOMException("timed out", "TimeoutError"));
    if (s === "network") return Promise.reject(new TypeError("connection refused"));
    return Promise.resolve(new Response(null, { status: s }));
  };
  return { fn, calls };
}

const A = "https://fcm.googleapis.com/fcm/send/device-a";
const B = "https://updates.push.services.mozilla.com/wpush/v2/device-b";
const OPTIONS = { topic: "a0000000000040008000000000000001", urgency: "high" as const, ttlSeconds: 86400 };

Deno.test("a push carries only the title and the deep link, encrypted, with VAPID and the push headers", async () => {
  const { config } = await testVapid();
  const f = fakeFetch({});
  const sender = createWebPushSender({ vapid: config, fetch: f.fn, nowSeconds: () => 1_800_000_000 });
  const res = await sender.send([sub(A)], { title: "Isha T. assigned you an instruction", url: "/tasks/KG-1001?thread=t1" }, OPTIONS);
  assertEquals(res, { ok: true, retry: false, detail: null, gone: [] });
  assertEquals(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assertEquals(url, A);
  assertEquals(init.method, "POST");
  const h = new Headers(init.headers);
  assert(h.get("authorization")?.startsWith("vapid t="));
  assertEquals(h.get("content-encoding"), "aes128gcm");
  assertEquals(h.get("ttl"), "86400");
  assertEquals(h.get("urgency"), "high");
  assertEquals(h.get("topic"), OPTIONS.topic);
  const plain = await decryptAsBrowser(new Uint8Array(init.body as ArrayBuffer), RFC.uaPublic, RFC.uaPrivate, RFC.auth);
  assertEquals(JSON.parse(plain), { title: "Isha T. assigned you an instruction", url: "/tasks/KG-1001?thread=t1" });
});

Deno.test("push outcomes: 404 and 410 are gone, 429 and 5xx retry, 400 fails, one device enough", async () => {
  const { config } = await testVapid();
  const msg = { title: "t", url: "/inbox" };
  const run = async (statuses: Record<string, number | "timeout" | "network">, subs: PushSubscription[]) => {
    const f = fakeFetch(statuses);
    return await createWebPushSender({ vapid: config, fetch: f.fn }).send(subs, msg, OPTIONS);
  };
  assertEquals(await run({ [A]: 410 }, [sub(A)]), { ok: false, retry: false, detail: "no_device", gone: [A] });
  assertEquals(await run({ [A]: 404, [B]: 201 }, [sub(A), sub(B)]), { ok: true, retry: false, detail: null, gone: [A] });
  assertEquals(await run({ [A]: 429 }, [sub(A)]), { ok: false, retry: true, detail: "http_429", gone: [] });
  assertEquals(await run({ [A]: 503 }, [sub(A)]), { ok: false, retry: true, detail: "http_503", gone: [] });
  assertEquals(await run({ [A]: "timeout" }, [sub(A)]), { ok: false, retry: true, detail: "timeout", gone: [] });
  assertEquals(await run({ [A]: "network" }, [sub(A)]), { ok: false, retry: true, detail: "network", gone: [] });
  assertEquals(await run({ [A]: 400 }, [sub(A)]), { ok: false, retry: false, detail: "http_400", gone: [] });
  // An endpoint on another host is never called and is expired; broken keys too.
  const f = fakeFetch({});
  const evil = "https://intranet.kigantoglobal.test/admin";
  const broken = { endpoint: B, p256dh: "AAAA", auth: RFC.auth };
  const res = await createWebPushSender({ vapid: config, fetch: f.fn }).send([sub(evil), broken], msg, OPTIONS);
  assertEquals(res, { ok: false, retry: false, detail: "no_device", gone: [evil, B] });
  assertEquals(f.calls.length, 0);
});

Deno.test("the mock push sender records and sends nothing", async () => {
  const mock = createMockPushSender();
  const res = await mock.send([sub(A)], { title: "t", url: "/inbox" }, OPTIONS);
  assertEquals(res, { ok: true, retry: false, detail: "mock", gone: [] });
  assertEquals(mock.sent.length, 1);
});
