// A made-up Google for the tests: the token endpoint, a few spreadsheets that keep what is written into them, and the notice
// channel. The shapes of the answers follow Google's public reference (Sheets API v4, Drive API v3); no account is
// connected yet, so nothing was recorded. Every name and address is fictional, and the service account's key is made anew in
// every test run (G-06, G-12, G-13).

import { encode } from "../_shared/base64url.ts";
import type { FetchLike } from "../_shared/http.ts";
import type { Cell, Grid } from "./google.ts";

export const ADDRESS = "panel@fixture-project.iam.gserviceaccount.com";
export const ACCESS_TOKEN = "fixture-access-token";

export interface FakeTab {
  gid: number;
  title: string;
  columns: number;
  grid: Grid;
  hidden: number[];
  protections: string[];
  lists: Record<number, string[]>;
  notes: Record<number, string>;
  /** Writing is refused: somebody protected the cells. */
  locked?: boolean;
}
export interface FakeFile {
  title: string;
  tabs: FakeTab[];
  permissions: Record<string, unknown>[] | null;
}
export interface Asked {
  method: string;
  path: string;
  // deno-lint-ignore no-explicit-any
  body: any;
}

export const fakeTab = (gid: number, title: string, grid: Grid): FakeTab => ({ gid, title, columns: 26, grid: grid.map((row) => [...row]), hidden: [], protections: [], lists: {}, notes: {} });

let pair: Promise<string> | null = null;
/** A service account's key file, with a key of this run. */
export function keyFile(): Promise<string> {
  pair ??= (async () => {
    const keys = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    ) as CryptoKeyPair;
    const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", keys.privateKey));
    const base64 = encode(der).replace(/-/g, "+").replace(/_/g, "/");
    return JSON.stringify({ type: "service_account", client_email: ADDRESS, private_key: `-----BEGIN PRIVATE KEY-----\n${base64}\n-----END PRIVATE KEY-----\n` });
  })();
  return pair;
}

export class FakeGoogle {
  files = new Map<string, FakeFile>();
  asked: Asked[] = [];
  /** The next answers by a word in the path, before the usual one: an outage, a limit. */
  next: { path: string; status: number; body?: unknown }[] = [];
  /** Runs before a request is answered: somebody types meanwhile. */
  meanwhile: ((asked: Asked) => void) | null = null;
  /** Runs when a writing is done and before its answer goes out. It may throw: the answer never comes. */
  written: (() => void) | null = null;

  count(word: string): number {
    return this.asked.filter((a) => a.path.includes(word)).length;
  }
  tab(file: string, gid: number): FakeTab {
    return this.files.get(file)!.tabs.find((t) => t.gid === gid)!;
  }

  readonly fetch: FetchLike = (input, init) => {
    const url = new URL(input);
    const path = decodeURIComponent(url.pathname);
    const raw = typeof init.body === "string" ? init.body : "";
    const asked: Asked = { method: init.method ?? "GET", path, body: raw.startsWith("{") ? JSON.parse(raw) : raw };
    this.meanwhile?.(asked);
    this.asked.push(asked);
    const planned = this.next.findIndex((n) => path.includes(n.path));
    if (planned >= 0) {
      const [n] = this.next.splice(planned, 1);
      return Promise.resolve(answer(n.status, n.body ?? {}));
    }
    if (url.hostname === "oauth2.googleapis.com") return Promise.resolve(answer(200, { access_token: ACCESS_TOKEN, expires_in: 3599 }));
    if (new Headers(init.headers).get("authorization") !== `Bearer ${ACCESS_TOKEN}`) return Promise.resolve(answer(401, {}));
    return Promise.resolve(this.answer(url, path, asked));
  };

  private answer(url: URL, path: string, { method, body }: Asked): Response {
    const id = /\/(?:spreadsheets|files)\/([^/:]+)/.exec(path)?.[1] ?? "";
    const file = this.files.get(id);
    if (!file) return answer(404, { error: { code: 404, message: "Requested entity was not found.", status: "NOT_FOUND" } });
    if (url.hostname === "www.googleapis.com") {
      if (path.endsWith("/watch")) return answer(200, { kind: "api#channel", id: body.id, resourceId: "fixture-resource", expiration: body.expiration });
      return answer(200, file.permissions === null ? {} : { permissions: file.permissions });
    }
    if (method === "GET") {
      return answer(200, {
        properties: { title: file.title },
        sheets: file.tabs.map((t) => ({
          // As Google writes it: a number that is 0 is there in this answer.
          properties: { sheetId: t.gid, title: t.title, sheetType: "GRID", gridProperties: { rowCount: 1000, columnCount: t.columns } },
          protectedRanges: t.protections.map((description) => ({ description })),
        })),
      });
    }
    if (path.endsWith("values:batchGetByDataFilter")) {
      const valueRanges = [];
      for (const { gridRange: r } of body.dataFilters) {
        const tab = file.tabs.find((t) => t.gid === r.sheetId);
        if (!tab) return answer(400, { error: { code: 400, message: `No grid with id: ${r.sheetId}`, status: "INVALID_ARGUMENT" } });
        const values = tab.grid.slice(0, r.endRowIndex).map((row) => trimmed(row.slice(r.startColumnIndex ?? 0, r.endColumnIndex)));
        while (values.length > 0 && values[values.length - 1].length === 0) values.pop();
        // The first tab has the number 0, which Google leaves out here.
        const { sheetId, ...rest } = r;
        valueRanges.push({ valueRange: { range: `${quoted(tab.title)}!A1:Z1000`, majorDimension: "ROWS", ...(values.length ? { values } : {}) }, dataFilters: [{ gridRange: sheetId === 0 ? rest : r }] });
      }
      return answer(200, { valueRanges });
    }
    const gids = JSON.stringify(body.requests).matchAll(/"sheetId":(\d+)/g);
    for (const [, gid] of gids) {
      if (file.tabs.find((t) => t.gid === Number(gid))?.locked) return answer(400, { error: { code: 400, message: "You are trying to edit a protected cell", status: "INVALID_ARGUMENT" } });
    }
    for (const request of body.requests) this.apply(file, request);
    this.written?.();
    const done = { replies: body.requests.map(() => ({})) };
    if (!body.includeSpreadsheetInResponse) return answer(200, done);
    const sheets = new Map<FakeTab, unknown[]>();
    for (const range of body.responseRanges as string[]) {
      const [, name, from, to] = /^(.+)!(\d+):(\d+)$/.exec(range)!;
      const t = file.tabs.find((x) => quoted(x.title) === name);
      if (!t) return answer(400, { error: { code: 400, message: `Unable to parse range: ${range}`, status: "INVALID_ARGUMENT" } });
      const rowData = t.grid.slice(Number(from) - 1, Number(to)).map((row) => ({ values: trimmed(row).map((cell) => (cell === "" ? {} : { effectiveValue: { [`${typeof cell === "boolean" ? "bool" : typeof cell}Value`]: cell } })) }));
      // startRow is left out when it is 0.
      sheets.set(t, [...(sheets.get(t) ?? []), { ...(from === "1" ? {} : { startRow: Number(from) - 1 }), rowData }]);
    }
    return answer(200, { ...done, updatedSpreadsheet: { sheets: [...sheets].map(([t, data]) => ({ properties: { sheetId: t.gid }, data })) } });
  }

  // deno-lint-ignore no-explicit-any
  private apply(file: FakeFile, request: any): void {
    const [kind] = Object.keys(request);
    const what = request[kind];
    const tab = (gid: number) => {
      const t = file.tabs.find((x) => x.gid === gid);
      if (!t) throw new Error(`no tab ${gid}`);
      return t;
    };
    if (kind === "addSheet") {
      const p = what.properties;
      file.tabs.push({ ...fakeTab(p.sheetId, p.title, []), columns: p.gridProperties.columnCount });
    } else if (kind === "updateCells") {
      const t = tab(what.range.sheetId);
      what.rows.forEach((row: { values: { userEnteredValue?: Record<string, Cell>; note?: string }[] }, i: number) =>
        row.values.forEach((cell, j) => {
          const r = what.range.startRowIndex + i;
          const c = what.range.startColumnIndex + j;
          if (c >= t.columns) throw new Error("outside the grid");
          if (what.fields.split(",").includes("note")) t.notes[c] = cell.note ?? "";
          if (!what.fields.split(",").includes("userEnteredValue")) return;
          while (t.grid.length <= r) t.grid.push([]);
          while (t.grid[r].length <= c) t.grid[r].push(null);
          t.grid[r][c] = Object.values(cell.userEnteredValue ?? {})[0] ?? null;
        })
      );
    } else if (kind === "appendDimension") tab(what.sheetId).columns += what.length;
    else if (kind === "updateDimensionProperties") {
      if (what.properties.hiddenByUser) tab(what.range.sheetId).hidden.push(what.range.startIndex);
    } else if (kind === "addProtectedRange") tab(what.protectedRange.range.sheetId).protections.push(what.protectedRange.description);
    else if (kind === "setDataValidation") {
      if (!what.rule) delete tab(what.range.sheetId).lists[what.range.startColumnIndex];
      else tab(what.range.sheetId).lists[what.range.startColumnIndex] = what.rule.condition.values.map((v: { userEnteredValue: string }) => v.userEnteredValue);
    } else if (kind !== "repeatCell") throw new Error(`unknown request ${kind}`);
  }
}

const quoted = (title: string): string => (/^[A-Za-z_]\w*$/.test(title) ? title : `'${title.replace(/'/g, "''")}'`);
function trimmed(row: readonly Cell[]): Cell[] {
  // An empty cell is "" in Google's answer, and those at the end are left out.
  const out: Cell[] = Array.from(row, (c) => c ?? "");
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out;
}
const answer = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
