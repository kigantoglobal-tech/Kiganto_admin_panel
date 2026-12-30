// Google Sheets and Drive for sync-sheets (P5 sheets, Q-49, docs/08). One service account; the sheets are shared with its
// address, and it owns none. Its key is the Vault secret integ_google_sheets: the key file Google gave, as it is.
//
// Scopes: spreadsheets (read and write the cells of what is shared with it) and drive.metadata.readonly (name, who can open
// the file, and files.watch). Quota of the Sheets API: 60 reads and 60 writes a minute for one account, so a file with 41
// tabs is one read (values:batchGetByDataFilter) and its changes one write (batchUpdate).
//
// A tab is addressed by its number (sheetId), never by its name, so a renamed or moved tab stays the same tab. Nothing is
// ever deleted: a batchUpdate that would is refused here (G-02). Errors are the runner's SyncError: a short code, never
// Google's text. Pure module: the fetch is passed in; tests use a fake Google (G-12).

import { type Call, type Classify, createCall, retryAfter, SyncError } from "../_shared/connector.ts";
import { assertionBody, GOOGLE_TOKEN_URL, signAssertion } from "../_shared/google_sa.ts";
import type { FetchLike } from "../_shared/http.ts";
import { Secret } from "../_shared/vault.ts";

export const SHEETS_URL = "https://sheets.googleapis.com/v4/spreadsheets";
export const DRIVE_URL = "https://www.googleapis.com/drive/v3/files";
export const HOSTS = ["oauth2.googleapis.com", "sheets.googleapis.com", "www.googleapis.com"] as const;
export const SCOPES = "https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.metadata.readonly";
/** Rows of records that one tab may have. */
export const MAX_ROWS = 5000;

export type Cell = string | number | boolean | null;
export type Grid = Cell[][];
export type Requests = Record<string, unknown>[];

export interface TabInfo {
  gid: number;
  title: string;
  rows: number;
  columns: number;
  /** Descriptions of its protected ranges, so that ours are not added twice. */
  protections: string[];
}

/** Who can open a file: sheet_files.shared. Null: Google does not say. */
export interface Shared {
  people: { email: string; role: string }[];
  domain?: string;
  anyone?: string;
}

export interface Google {
  readonly address: string;
  /** Reads of the Sheets API so far (its quota is counted by the minute). */
  reads(): number;
  info(fileId: string): Promise<{ title: string; tabs: TabInfo[] }>;
  shared(fileId: string): Promise<Shared | null>;
  /** The cells of each tab from its first row, by its number. `rows`: only so many; `column`: only this one (from 0). */
  read(fileId: string, gids: number[], only?: { rows?: number; column?: number }): Promise<Map<number, Grid>>;
  /**
   * see: lines (from 0) as they stand right after this very writing, with the first line; Google does both in one step. Null:
   * it did not say. A tab has to be read once before, for its name.
   */
  write(fileId: string, requests: Requests, see?: { gid: number; rows: number[] }): Promise<Map<number, Cell[]> | null>;
  /** Asks Google to call `address` when the file changes. Returns until when (ISO). At most a day. */
  watch(fileId: string, channel: { id: string; token: string; address: string }): Promise<string>;
}

interface GridData {
  startRow?: number;
  startColumn?: number;
  rowData?: { values?: { effectiveValue?: { numberValue?: number; stringValue?: string; boolValue?: boolean } }[] }[];
}
const valueOf = (v?: { numberValue?: number; stringValue?: string; boolValue?: boolean }): Cell => (v === undefined || v === null ? null : v.numberValue ?? v.stringValue ?? v.boolValue ?? "#ERROR");
const SEEN = "updatedSpreadsheet.sheets(properties.sheetId,data(startRow,startColumn,rowData.values.effectiveValue))";
const MOST_RANGES = 200;
/** Whole lines (from 0) as A1 ranges, those that follow each other in one; the first line of the tab always. */
export function rowRanges(tab: string, rows: readonly number[]): string[] {
  const sorted = [...new Set([0, ...rows])].sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const row of sorted) {
    const last = runs[runs.length - 1];
    if (last !== undefined && row === last[1] + 1) last[1] = row;
    else runs.push([row, row]);
  }
  if (runs.length > MOST_RANGES) runs.splice(1, runs.length, [runs[1][0], runs[runs.length - 1][1]]);
  return runs.map(([a, b]) => `${tab}!${a + 1}:${b + 1}`);
}

/** Google's refusals. 403 with a rate reason is a rate limit, not a lost access. */
const classify: Classify = (status, body, headers) => {
  const error = (body as { error?: { errors?: { reason?: unknown }[]; status?: unknown } } | null)?.error;
  const reason = String(error?.errors?.[0]?.reason ?? error?.status ?? "");
  if (status === 429 || (status === 403 && /rate|quota|RESOURCE_EXHAUSTED/i.test(reason))) {
    return new SyncError("rate_limit", "rate_limited", { retryAfterMs: retryAfter(headers, Date.now()) });
  }
  return null;
};

/** A batchUpdate that would delete anything is a fault of ours, and is not sent. */
export function refuseDeletes(requests: Requests): void {
  for (const request of requests) {
    for (const kind of Object.keys(request)) {
      if (/^delete|^cutPaste$|^trimWhitespace$|^findReplace$/i.test(kind)) throw new SyncError("target", "connector_error");
    }
  }
}

export function createGoogle(key: string, fetchFn: FetchLike, now: () => number = () => Date.now()): Google {
  const secret = new Secret(key);
  const email = secret.field("client_email");
  const privateKeyPem = secret.field("private_key");
  if (!email || !privateKeyPem) throw new SyncError("auth", "token_missing");
  const call: Call = createCall(fetchFn, HOSTS, now);
  let token: { value: string; until: number } | null = null;
  let reads = 0;
  /** The name of each tab as a range has it ('Our tasks'), from the last reading. */
  const names = new Map<string, string>();

  const bearer = async (): Promise<string> => {
    if (token !== null && token.until > now() + 60_000) return token.value;
    let assertion: string;
    try {
      assertion = await signAssertion({ email, privateKeyPem }, SCOPES, now());
    } catch {
      throw new SyncError("auth", "http_401"); // a key that was pasted in part
    }
    const { body } = await call(
      GOOGLE_TOKEN_URL,
      { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: assertionBody(assertion) },
      (status) => (status === 400 || status === 401 || status === 403 ? new SyncError("auth", "http_401") : null),
    );
    const { access_token, expires_in } = (body ?? {}) as { access_token?: unknown; expires_in?: unknown };
    if (typeof access_token !== "string") throw new SyncError("auth", "http_401");
    token = { value: access_token, until: now() + (typeof expires_in === "number" ? expires_in : 3600) * 1000 };
    return token.value;
  };
  const ask = async (method: "GET" | "POST", url: string, body?: unknown): Promise<unknown> => {
    const headers: Record<string, string> = { Authorization: `Bearer ${await bearer()}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    return (await call(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, classify)).body;
  };
  const file = (id: string) => encodeURIComponent(id);

  return {
    address: email,
    reads: () => reads,
    async info(fileId) {
      reads += 1;
      const fields = "properties.title,sheets(properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount)),protectedRanges.description)";
      const out = (await ask("GET", `${SHEETS_URL}/${file(fileId)}?fields=${encodeURIComponent(fields)}`)) as {
        properties?: { title?: string };
        sheets?: {
          properties?: { sheetId?: number; title?: string; sheetType?: string; gridProperties?: { rowCount?: number; columnCount?: number } };
          protectedRanges?: { description?: string }[];
        }[];
      } | null;
      return {
        title: out?.properties?.title ?? "",
        tabs: (out?.sheets ?? []).filter((s) => (s.properties?.sheetType ?? "GRID") === "GRID").map((s) => ({
          gid: s.properties?.sheetId ?? 0,
          title: s.properties?.title ?? "",
          rows: s.properties?.gridProperties?.rowCount ?? 1000,
          columns: s.properties?.gridProperties?.columnCount ?? 26,
          protections: (s.protectedRanges ?? []).map((p) => p.description ?? ""),
        })),
      };
    },
    async shared(fileId) {
      const fields = "permissions(type,role,emailAddress,domain,deleted)";
      const out = (await ask("GET", `${DRIVE_URL}/${file(fileId)}?supportsAllDrives=true&fields=${encodeURIComponent(fields)}`)) as {
        permissions?: { type?: string; role?: string; emailAddress?: string; deleted?: boolean }[];
      } | null;
      if (!Array.isArray(out?.permissions)) return null; // a shared drive, or an editor who may not see it
      const shared: Shared = { people: [] };
      for (const p of out.permissions) {
        if (p.deleted) continue;
        const role = p.role ?? "reader";
        if (p.type === "anyone") shared.anyone = role;
        else if (p.type === "domain") shared.domain = role;
        else shared.people.push({ email: (p.emailAddress ?? "").toLowerCase(), role }); // a person, or a group by its address
      }
      return shared;
    },
    async read(fileId, gids, only = {}) {
      const out = new Map<number, Grid>();
      if (gids.length === 0) return out;
      reads += 1;
      const body = await ask("POST", `${SHEETS_URL}/${file(fileId)}/values:batchGetByDataFilter`, {
        dataFilters: gids.map((sheetId) => ({
          gridRange: {
            sheetId,
            startRowIndex: 0,
            // One row more than may be there: more than that is said, not cut off.
            endRowIndex: only.rows ?? MAX_ROWS + 2,
            ...(only.column === undefined ? {} : { startColumnIndex: only.column, endColumnIndex: only.column + 1 }),
          },
        })),
        majorDimension: "ROWS",
        // Numbers as they are, dates as numbers of days: not as the sheet happens to show them.
        valueRenderOption: "UNFORMATTED_VALUE",
        dateTimeRenderOption: "SERIAL_NUMBER",
      }) as { valueRanges?: { valueRange?: { range?: string; values?: Grid }; dataFilters?: { gridRange?: { sheetId?: number } }[] }[] } | null;
      for (const range of body?.valueRanges ?? []) {
        // Google leaves a number out when it is 0: the first tab.
        for (const filter of range.dataFilters ?? []) {
          const gid = filter.gridRange?.sheetId ?? 0;
          out.set(gid, range.valueRange?.values ?? []);
          const name = /^(.+)![^!]*$/.exec(range.valueRange?.range ?? "")?.[1];
          if (name !== undefined) names.set(`${fileId} ${gid}`, name);
        }
      }
      return out;
    },
    async write(fileId, requests, see) {
      const seen = new Map<number, Cell[]>();
      if (requests.length === 0) return seen;
      refuseDeletes(requests);
      const tab = see === undefined ? undefined : names.get(`${fileId} ${see.gid}`);
      const look = see !== undefined && tab !== undefined;
      let body: unknown;
      try {
        body = await ask("POST", `${SHEETS_URL}/${file(fileId)}:batchUpdate${look ? `?fields=${encodeURIComponent(SEEN)}` : ""}`, {
          requests,
          ...(look ? { includeSpreadsheetInResponse: true, responseIncludeGridData: true, responseRanges: rowRanges(tab, see.rows) } : {}),
        });
      } catch (error) {
        // Written, and only its answer is too long: long texts in many lines.
        if (look && error instanceof SyncError && error.code === "too_large") return null;
        // Reading works and writing does not: only a viewer, or somebody protected the cells.
        if (error instanceof SyncError && /^http_40[03]$/.test(error.code)) throw new SyncError("target", "write_refused");
        throw error;
      }
      if (see === undefined) return seen;
      const sheets = (body as { updatedSpreadsheet?: { sheets?: { properties?: { sheetId?: number }; data?: GridData[] }[] } } | null)?.updatedSpreadsheet?.sheets;
      const data = sheets?.find((x) => (x.properties?.sheetId ?? 0) === see.gid)?.data;
      if (data === undefined) return null;
      for (const row of [0, ...see.rows]) seen.set(row, []);
      for (const part of data) {
        (part.rowData ?? []).forEach((row, at) => {
          const before: Cell[] = Array(part.startColumn ?? 0).fill(null);
          seen.set((part.startRow ?? 0) + at, [...before, ...(row.values ?? []).map((cell) => valueOf(cell?.effectiveValue))]);
        });
      }
      return seen;
    },
    async watch(fileId, channel) {
      const day = now() + 86_400_000;
      const out = (await ask("POST", `${DRIVE_URL}/${file(fileId)}/watch?supportsAllDrives=true`, {
        id: channel.id,
        type: "web_hook",
        address: channel.address,
        token: channel.token,
        expiration: String(day),
      })) as { expiration?: string } | null;
      const until = Number(out?.expiration);
      return new Date(Number.isFinite(until) && until > 0 ? until : now() + 3_600_000).toISOString();
    },
  };
}
