// The layout of a connected tab and what a run writes into it (P5 sheets). Pure: no network, no database.
//
// The person's own columns stay where they are, in any order. Two columns of ours stand at the right end:
//   panel_state   what became of the row: "Saved 28 Dec, 3:42 pm", or what is wrong
//   panel_id      a hidden id that keeps a row and its record together when rows are sorted, moved or inserted
// Neither is protected: Google may refuse ordinary editors to sort or delete rows across a protected column, and a lost id does
// no harm (the row is found again by what it says). The headings get a note each, from spec/sheet_words.py: what to write,
// needed or not, an example; the colour of a heading says whether its cells are needed.

import type { Cell, Grid, Requests } from "./google.ts";
import { HELP } from "./help.gen.ts";

export const STATE = "panel_state";
export const ID = "panel_id";
const PROTECT_HEAD = "Kiganto OS: the panel finds the columns by these words";

export interface LayoutColumn {
  header: string;
  type: "text" | "number" | "date" | "time" | "yes";
  required: boolean;
  part: string;
  choices: string[] | null;
}
/** A cell the panel wants in the sheet: its text, and what it is. */
export interface Want {
  v: string | null;
  t: LayoutColumn["type"];
}

/** The same rule as private.sheet_heading: "Brand slug" is brand_slug. */
export const heading = (value: Cell | undefined): string =>
  String(value ?? "").trim().replace(/[\s_-]+/g, "_").toLowerCase().replace(/^_+|_+$/g, "");

export const blank = (value: Cell | undefined): boolean => value === null || value === undefined || String(value).trim() === "";

const EPOCH = Date.UTC(1899, 11, 30);

/** A cell as the Sheets API takes it. A text is always a text, never a formula, whatever it begins with. */
export function cellData({ v, t }: Want): { value: Record<string, unknown>; format?: Record<string, unknown> } {
  if (v === null || v === "") return { value: {} };
  if (t === "number" && Number.isFinite(Number(v))) return { value: { numberValue: Number(v) } };
  if (t === "yes") return { value: { boolValue: v === "true" } };
  const day = /^(\d{4})-(\d\d)-(\d\d)(?: (\d\d):(\d\d))?$/.exec(v);
  if ((t === "date" || t === "time") && day) {
    const [, y, m, d, hh = "0", mm = "0"] = day;
    const serial = (Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm)) - EPOCH) / 86_400_000;
    return {
      value: { numberValue: serial },
      format: t === "date" ? { type: "DATE", pattern: "yyyy-mm-dd" } : { type: "DATE_TIME", pattern: "yyyy-mm-dd hh:mm" },
    };
  }
  return { value: { stringValue: v } };
}

/** Writes one cell; row and column from 0. */
export function put(gid: number, row: number, column: number, want: Want): Requests[number] {
  const { value, format } = cellData(want);
  return {
    updateCells: {
      range: { sheetId: gid, startRowIndex: row, endRowIndex: row + 1, startColumnIndex: column, endColumnIndex: column + 1 },
      rows: [{ values: [{ userEnteredValue: value, ...(format ? { userEnteredFormat: { numberFormat: format } } : {}) }] }],
      fields: format ? "userEnteredValue,userEnteredFormat.numberFormat" : "userEnteredValue",
    },
  };
}

/** Writes texts into one column, rows that follow each other in one request. */
export function putColumn(gid: number, column: number, texts: ReadonlyMap<number, string>): Requests {
  const out: Requests = [];
  const rows = [...texts.keys()].sort((a, b) => a - b);
  for (let i = 0; i < rows.length;) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1] === rows[j] + 1) j += 1;
    out.push({
      updateCells: {
        range: { sheetId: gid, startRowIndex: rows[i], endRowIndex: rows[j] + 1, startColumnIndex: column, endColumnIndex: column + 1 },
        rows: rows.slice(i, j + 1).map((row) => {
          const text = texts.get(row)!;
          return { values: [text === "" ? {} : { userEnteredValue: { stringValue: text } }] };
        }),
        fields: "userEnteredValue",
      },
    });
    i = j + 1;
  }
  return out;
}

/** The lists to choose from, by heading. */
export function listRequests(gid: number, heads: readonly string[], lists: Readonly<Record<string, string[]>>): Requests {
  return Object.entries(lists).flatMap(([header, choices]) => {
    const at = heads.indexOf(header);
    if (at < 0 || choices.length > 200) return [];
    // No list any more: whoever can open the file would read names in it that the panel does not show them.
    if (choices.length === 0) return [{ setDataValidation: { range: { sheetId: gid, startRowIndex: 1, startColumnIndex: at, endColumnIndex: at + 1 } } }];
    return [{
      setDataValidation: {
        range: { sheetId: gid, startRowIndex: 1, startColumnIndex: at, endColumnIndex: at + 1 },
        // strict false: "Team Lead" for team_lead is fine; the panel says what is not.
        rule: {
          condition: { type: "ONE_OF_LIST", values: choices.map((x) => ({ userEnteredValue: x })) },
          showCustomUi: true,
          strict: false,
        },
      },
    }];
  });
}

/** The same colours as in templates/sheets/*.xlsx (spec/xlsx.py). */
const COLOURS = {
  needed: { red: 1, green: 217 / 255, blue: 102 / 255 },
  optional: { red: 217 / 255, green: 226 / 255, blue: 243 / 255 },
  panel: { red: 217 / 255, green: 217 / 255, blue: 217 / 255 },
} as const;

/** A note and a colour on every heading we know. The heading itself, and columns that are not ours, stay as they are. */
export function noteRequests(gid: number, heads: readonly string[], kind: string): Requests {
  const help = HELP[kind] ?? {};
  return heads.flatMap((header, at) => {
    const words = Object.hasOwn(help, header) && heads.indexOf(header) === at ? help[header] : undefined;
    if (!words) return [];
    return [{
      updateCells: {
        range: { sheetId: gid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: at, endColumnIndex: at + 1 },
        rows: [{ values: [{ note: words.note, userEnteredFormat: { backgroundColorStyle: { rgbColor: COLOURS[words.need] } } }] }],
        fields: "note,userEnteredFormat.backgroundColorStyle",
      },
    }];
  });
}

/** Our two columns; the id hidden. */
function ours(gid: number, state: number, id: number, known: readonly string[]): Requests {
  const out: Requests = [
    put(gid, 0, state, { v: STATE, t: "text" }),
    put(gid, 0, id, { v: ID, t: "text" }),
    {
      updateDimensionProperties: {
        range: { sheetId: gid, dimension: "COLUMNS", startIndex: id, endIndex: id + 1 },
        properties: { hiddenByUser: true },
        fields: "hiddenByUser",
      },
    },
    {
      updateDimensionProperties: {
        range: { sheetId: gid, dimension: "COLUMNS", startIndex: state, endIndex: state + 1 },
        properties: { pixelSize: 320 },
        fields: "pixelSize",
      },
    },
  ];
  if (!known.includes(PROTECT_HEAD)) {
    // A warning only: people may add columns of their own.
    out.push({
      addProtectedRange: {
        protectedRange: { range: { sheetId: gid, startRowIndex: 0, endRowIndex: 1 }, description: PROTECT_HEAD, warningOnly: true },
      },
    });
  }
  return out;
}

/** What a tab needs before its rows can be followed, and where our columns are. Nothing of the person's is moved. */
export function layOut(
  tab: { gid: number; columns: number; protections: readonly string[] },
  grid: Grid,
  kind: string,
): { state: number; id: number; requests: Requests } {
  const heads = (grid[0] ?? []).map(heading);
  let state = heads.indexOf(STATE);
  let id = heads.indexOf(ID);
  // Right of everything that is written anywhere, a note beside the table included.
  let next = grid.reduce((most, row) => Math.max(most, row.length), 0);
  if (state < 0) state = next++;
  if (id < 0) id = next++;
  const need = Math.max(state, id) + 1;
  const requests: Requests = need > tab.columns ? [{ appendDimension: { sheetId: tab.gid, dimension: "COLUMNS", length: need - tab.columns } }] : [];
  requests.push(...ours(tab.gid, state, id, tab.protections), ...noteRequests(tab.gid, heads, kind));
  return { state, id, requests };
}

/** A new tab for a kind, in a file that has none: headings, lists, formats. The rest comes when it is taken over. */
export function newTab(gid: number, kind: string, layout: readonly LayoutColumn[]): Requests {
  const heads = layout.map((c) => c.header);
  const out: Requests = [
    {
      addSheet: {
        properties: { sheetId: gid, title: kind, gridProperties: { rowCount: 1000, columnCount: heads.length + 2, frozenRowCount: 1 } },
      },
    },
    {
      updateCells: {
        range: { sheetId: gid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: heads.length },
        rows: [{ values: heads.map((h) => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { textFormat: { bold: true } } })) }],
        fields: "userEnteredValue,userEnteredFormat.textFormat.bold",
      },
    },
  ];
  layout.forEach((c, at) => {
    const pattern = c.type === "date" ? { type: "DATE", pattern: "yyyy-mm-dd" }
      : c.type === "time" ? { type: "DATE_TIME", pattern: "yyyy-mm-dd hh:mm" }
      : c.type === "text" ? { type: "TEXT" } : null; // so that no phone number or reference is turned into a number
    if (pattern === null) return;
    out.push({
      repeatCell: {
        range: { sheetId: gid, startRowIndex: 1, startColumnIndex: at, endColumnIndex: at + 1 },
        cell: { userEnteredFormat: { numberFormat: pattern } },
        fields: "userEnteredFormat.numberFormat",
      },
    });
  });
  const choices = Object.fromEntries(layout.flatMap((c) => (c.choices ? [[c.header, c.choices]] : [])));
  return [...out, ...noteRequests(gid, heads, kind), ...listRequests(gid, heads, choices)];
}

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
/** Of what a row or a tab says; empty cells at the end do not count. */
export async function hashOf(value: unknown): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value))));
}
/** A row without our two columns, and without the empty cells at its end. */
export function ownCells(row: readonly Cell[], state: number, id: number): Cell[] {
  const out = row.map((cell, at) => (at === state || at === id || blank(cell) ? null : cell));
  while (out.length > 0 && out[out.length - 1] === null) out.pop();
  return out;
}
