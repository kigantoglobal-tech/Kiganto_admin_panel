// Signing in to Google as a service account (docs/08): a short JWT signed with the account's private key, which
// Google's token endpoint exchanges for an access token of at most an hour. Used by gcal.ts (as a person) and by
// sync-seo (as the service account itself).
// Pure module: no Deno globals, no network. The key is never logged; a key that cannot be read throws.

import { decode, encode } from "./base64url.ts";
import { GOOGLE_TOKEN_URL } from "./gmail.ts";

export { GOOGLE_TOKEN_URL };

export interface ServiceAccount {
  /** The key file's client_email. */
  email: string;
  /** The key file's private_key: PKCS #8 PEM; "\n" escapes are accepted. */
  privateKeyPem: string;
}

/** The signed JWT. sub: act as this Workspace person (domain-wide delegation only). */
export async function signAssertion(account: ServiceAccount, scope: string, nowMs: number, sub?: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "pkcs8",
    decode(account.privateKeyPem.replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")) as Uint8Array<ArrayBuffer>,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const iat = Math.floor(nowMs / 1000);
  const part = (value: unknown) => encode(text.encode(JSON.stringify(value)));
  const claims = { iss: account.email, ...(sub === undefined ? {} : { sub }), scope, aud: GOOGLE_TOKEN_URL, iat, exp: iat + 3600 };
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part(claims)}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, text.encode(unsigned));
  return `${unsigned}.${encode(new Uint8Array(signature))}`;
}

/** The body of the token request (application/x-www-form-urlencoded). */
export const assertionBody = (assertion: string): string =>
  new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString();
