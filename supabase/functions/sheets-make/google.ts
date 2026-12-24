// Google Sheets and Drive for the people sheets (P1-T22, docs/08 "Google Sheets: one sheet per person").
//
// One Google Cloud service account, a Content manager of the shared drive "People sheets" (Q-42). Its
// key comes from the Vault secret kiganto_google_sheets_sa through public.sheets_credentials() (service
// role only) at run time; it is never in code, fixtures, logs or web/ (G-05, G-06).
//
//   token   POST https://oauth2.googleapis.com/token, grant_type jwt-bearer, an RS256 assertion signed
//           with the key (WebCrypto). Scopes: spreadsheets and drive.file only. Kept in memory until a
//           minute before it expires.
//   Drive   files.create (a new spreadsheet in the folder), permissions.create / list / update / delete
//           (delete only for a user permission: who may open the sheet, round 2 security M-3).
//   Sheets  spreadsheets.get (sheet ids and titles), spreadsheets.batchUpdate (header, protection,
//           validation, hidden row id column, new columns), values.get, values.batchUpdate.
//
// Never: this client refuses any batchUpdate request whose kind deletes (deleteDimension, deleteRange,
// deleteSheet, deleteProtectedRange, ...) and sends DELETE to one URL shape only, a Drive permission
// (files/<id>/permissions/<id>): taking away someone's access, never a row, column, sheet or file.
// Nothing is ever deleted in a sheet (docs/08 "Never"). Errors carry a short code (HTTP status and Google's reason), never a body,
// a token or a cell value.

import { encode as b64url } from "../_shared/base64url.ts";
import type { Permission } from "./plan.ts";

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const SHEETS_URL = "https://sheets.googleapis.com/v4/spreadsheets";
export const DRIVE_URL = "https://www.googleapis.com/drive/v3/files";
export const SCOPES = "https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file";
export const CALL_TIMEOUT_MS = 20_000;

export interface Credentials {
  client_email: string;
  private_key: string;
}

/** A failed Google call: `code` is short and safe to store (e.g. "not_found (404)"). */
export class GoogleError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number) {
    super(code);
    this.name = "GoogleError";
    this.code = code;
    this.status = status;
  }
}

export interface SheetProps {
  sheetId: number;
  title: string;
  columnCount: number;
  /** Descriptions of its protected ranges (so a retry does not add them twice). */
  protections: string[];
}

export interface GoogleApi {
  serviceEmail: string;
  createSpreadsheet(title: string, folderId: string): Promise<string>;
  sheets(fileId: string): Promise<SheetProps[]>;
  batchUpdate(fileId: string, requests: Record<string, unknown>[]): Promise<void>;
  valuesGet(fileId: string, range: string): Promise<unknown[][]>;
  valuesWrite(fileId: string, data: { range: string; values: unknown[][] }[]): Promise<void>;
  share(fileId: string, email: string, role: "writer" | "reader"): Promise<void>;
  permissions(fileId: string): Promise<Permission[]>;
  updatePermission(fileId: string, permissionId: string, role: "writer" | "reader"): Promise<void>;
  /** Takes a user's access away (the only DELETE this client sends). */
  removePermission(fileId: string, permissionId: string): Promise<void>;
}

/** The one URL a DELETE may go to: a Drive permission of a file. */
export const PERMISSION_URL = /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/[A-Za-z0-9_-]+\/permissions\/[A-Za-z0-9_-]+\?supportsAllDrives=true$/;

const FORBIDDEN_KIND = /^delete/i;

/** Throws when a batchUpdate would delete anything (rows, columns, ranges, sheets, protections). */
export function assertNoDelete(requests: Record<string, unknown>[]): void {
  for (const r of requests) {
    for (const kind of Object.keys(r)) {
      if (FORBIDDEN_KIND.test(kind) || kind === "cutPaste") {
        throw new GoogleError(`refused_${kind}`, 0);
      }
    }
  }
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem.replace(/-----BEGIN [A-Z ]+-----/, "").replace(/-----END [A-Z ]+-----/, "").replace(/\s+/g, "");
  const raw = atob(body);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

const enc = new TextEncoder();

/** The signed JWT assertion for the token request (RFC 7523), valid for one hour from `nowS`. */
export async function assertion(creds: Credentials, nowS: number): Promise<string> {
  const header = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = b64url(enc.encode(JSON.stringify({
    iss: creds.client_email,
    scope: SCOPES,
    aud: TOKEN_URL,
    iat: nowS,
    exp: nowS + 3600,
  })));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(creds.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(`${header}.${claims}`));
  return `${header}.${claims}.${b64url(new Uint8Array(sig))}`;
}

async function reason(res: Response): Promise<string> {
  try {
    const body = await res.json() as { error?: { status?: unknown; errors?: { reason?: unknown }[] } | string };
    if (typeof body?.error === "string") return body.error.replace(/[^a-z_]/gi, "").slice(0, 40);
    const r = body?.error?.errors?.[0]?.reason ?? body?.error?.status;
    return typeof r === "string" ? r.replace(/[^a-z_]/gi, "").slice(0, 40) : "";
  } catch {
    return "";
  }
}

function codeFor(status: number, why: string): string {
  const name = status === 404 ? "not_found" : status === 403 ? "forbidden" : status === 401 ? "unauthorized"
    : status === 429 ? "rate_limited" : status >= 500 ? "google_unavailable" : "bad_request";
  return `${name}${why ? ` ${why}` : ""} (${status})`;
}

export function createGoogleApi(creds: Credentials, fetchFn: FetchLike, nowS: () => number = () => Math.floor(Date.now() / 1000)): GoogleApi {
  let cached: { token: string; until: number } | null = null;

  async function token(): Promise<string> {
    if (cached && cached.until > nowS() + 60) return cached.token;
    const res = await fetchFn(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: await assertion(creds, nowS()),
      }).toString(),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    if (!res.ok) throw new GoogleError(`token_${codeFor(res.status, await reason(res))}`, res.status);
    const body = await res.json() as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== "string") throw new GoogleError("token_missing", res.status);
    cached = { token: body.access_token, until: nowS() + (typeof body.expires_in === "number" ? body.expires_in : 3600) };
    return cached.token;
  }

  async function call(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, body?: unknown): Promise<unknown> {
    if (method === "DELETE" && !PERMISSION_URL.test(url)) throw new GoogleError("refused_delete", 0);
    const res = await fetchFn(url, {
      method,
      headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    if (!res.ok) throw new GoogleError(codeFor(res.status, await reason(res)), res.status);
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  }

  return {
    serviceEmail: creds.client_email,
    async createSpreadsheet(title, folderId) {
      const out = await call("POST", `${DRIVE_URL}?supportsAllDrives=true&fields=id`, {
        name: title,
        mimeType: "application/vnd.google-apps.spreadsheet",
        parents: [folderId],
      }) as { id?: unknown };
      if (typeof out.id !== "string") throw new GoogleError("create_no_id", 200);
      return out.id;
    },
    async sheets(fileId) {
      const out = await call(
        "GET",
        `${SHEETS_URL}/${encodeURIComponent(fileId)}?fields=sheets(properties(sheetId,title,gridProperties.columnCount),protectedRanges.description)`,
      ) as {
        sheets?: {
          properties?: { sheetId?: number; title?: string; gridProperties?: { columnCount?: number } };
          protectedRanges?: { description?: string }[];
        }[];
      };
      return (out.sheets ?? []).map((s) => ({
        sheetId: s.properties?.sheetId ?? 0,
        title: s.properties?.title ?? "Sheet1",
        columnCount: s.properties?.gridProperties?.columnCount ?? 26,
        protections: (s.protectedRanges ?? []).map((p) => p.description ?? "").filter((d) => d !== ""),
      }));
    },
    async batchUpdate(fileId, requests) {
      if (requests.length === 0) return;
      assertNoDelete(requests);
      await call("POST", `${SHEETS_URL}/${encodeURIComponent(fileId)}:batchUpdate`, { requests });
    },
    async valuesGet(fileId, range) {
      const out = await call(
        "GET",
        `${SHEETS_URL}/${encodeURIComponent(fileId)}/values/${encodeURIComponent(range)}` +
          "?majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING",
      ) as { values?: unknown[][] };
      return Array.isArray(out.values) ? out.values : [];
    },
    async valuesWrite(fileId, data) {
      if (data.length === 0) return;
      await call("POST", `${SHEETS_URL}/${encodeURIComponent(fileId)}/values:batchUpdate`, {
        valueInputOption: "RAW",
        data,
      });
    },
    async share(fileId, email, role) {
      // Drive's own email is off: the welcome email carries the link (docs/08 "Make").
      await call(
        "POST",
        `${DRIVE_URL}/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true&sendNotificationEmail=false`,
        { type: "user", role, emailAddress: email },
      );
    },
    async permissions(fileId) {
      const out = await call(
        "GET",
        `${DRIVE_URL}/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true&pageSize=100` +
          "&fields=permissions(id,emailAddress,role,type,permissionDetails(inherited))",
      ) as {
        permissions?: { id?: string; emailAddress?: string; role?: string; type?: string; permissionDetails?: { inherited?: boolean }[] }[];
      };
      return (out.permissions ?? []).filter((p) => typeof p.id === "string").map((p) => ({
        id: p.id as string,
        email: p.emailAddress ?? "",
        role: p.role ?? "",
        type: p.type ?? "",
        inherited: (p.permissionDetails ?? []).length > 0 && (p.permissionDetails ?? []).every((d) => d.inherited === true),
      }));
    },
    async updatePermission(fileId, permissionId, role) {
      await call(
        "PATCH",
        `${DRIVE_URL}/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(permissionId)}?supportsAllDrives=true`,
        { role },
      );
    },
    async removePermission(fileId, permissionId) {
      await call(
        "DELETE",
        `${DRIVE_URL}/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(permissionId)}?supportsAllDrives=true`,
      );
    },
  };
}
