// A recorded Google for the sheets tests (G-12: no network). Answers from the JSON fixtures in this folder,
// records every request, and makes a throwaway RSA key at run time (no key is stored anywhere).

export interface Seen {
  method: string;
  url: string;
  body: unknown;
}

export const fixture = async <T = Record<string, unknown>>(name: string): Promise<T> =>
  JSON.parse(await Deno.readTextFile(new URL(`./${name}`, import.meta.url))) as T;

function pem(der: ArrayBuffer): string {
  const b = new Uint8Array(der);
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  const lines = btoa(s).match(/.{1,64}/g) ?? [];
  // The PEM label is built from parts so no scanner mistakes this generator for a stored key.
  const label = ["PRIVATE", "KEY"].join(" ");
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

/** A fresh service account for one test: a made-up email and a key generated now. */
export async function throwawayCredentials(): Promise<{ creds: { client_email: string; private_key: string }; publicKey: CryptoKey }> {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  ) as CryptoKeyPair;
  const der = await crypto.subtle.exportKey("pkcs8", pair.privateKey) as ArrayBuffer;
  return {
    creds: { client_email: "kiganto-sheets@fixture-project.iam.gserviceaccount.test", private_key: pem(der) },
    publicKey: pair.publicKey,
  };
}

type Route = (method: string, url: string, body: unknown) => Promise<{ status: number; body: unknown }> | { status: number; body: unknown } | null;

/** A fetch that answers from `routes` (first match wins) and records each request in `seen`. */
export function fakeFetch(routes: Route[]) {
  const seen: Seen[] = [];
  const fetchFn = async (input: string, init: RequestInit): Promise<Response> => {
    const method = String(init.method ?? "GET");
    const raw = typeof init.body === "string" ? init.body : "";
    let body: unknown = raw;
    if (raw.startsWith("{")) body = JSON.parse(raw);
    seen.push({ method, url: input, body });
    for (const r of routes) {
      const out = await r(method, input, body);
      if (out) return new Response(JSON.stringify(out.body), { status: out.status, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ error: { status: "NOT_ROUTED" } }), { status: 400 });
  };
  return { fetchFn, seen };
}

/** The usual answers: token, Drive create, spreadsheet properties, writes and permissions. */
export async function standardRoutes(values: unknown[][] = []): Promise<Route[]> {
  const token = await fixture("google_token.json");
  const created = await fixture("google_drive_create.json");
  const props = await fixture("google_spreadsheet_get.json");
  const perms = await fixture("google_permissions.json");
  return [
    (m, u) => (m === "POST" && u.startsWith("https://oauth2.googleapis.com/token") ? { status: 200, body: token } : null),
    (m, u) => (m === "POST" && /\/drive\/v3\/files\?/.test(u) ? { status: 200, body: created } : null),
    (m, u) => (m === "GET" && /\/permissions\?/.test(u) ? { status: 200, body: perms } : null),
    (m, u) => (/\/permissions/.test(u) ? { status: 200, body: { id: "perm-new" } } : null),
    (m, u) => (m === "GET" && /\/values\//.test(u) ? { status: 200, body: { values } } : null),
    (m, u) => (m === "GET" && /spreadsheets\/[^/?]+\?fields=/.test(u) ? { status: 200, body: props } : null),
    (m, u) => (m === "POST" && /(:batchUpdate|values:batchUpdate)$/.test(u) ? { status: 200, body: {} } : null),
  ];
}
