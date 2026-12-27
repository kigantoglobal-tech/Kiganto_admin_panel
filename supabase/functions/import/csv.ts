// CSV reader for the import function (RFC 4180, as spreadsheet apps write it).
//
//   * comma separated, or by the semicolon or tab a European or a "Text" export of Excel writes (the caller says
//     which: separatorOf); a value may be quoted with "..." and then hold commas, line breaks and "" for a
//     quote; a byte order mark at the start is ignored; lines end in CRLF, LF or CR;
//   * `row` is the spreadsheet row number: the header is row 1, and a value with a line break inside
//     quotes does not start a new row;
//   * strict where a spreadsheet would never write the text, so a damaged file is refused with its row
//     rather than read wrongly: a quote inside an unquoted value, text after a closing quote, and a
//     quote that is never closed.
//
// Pure module: no Deno globals, no network.

export type CsvRecord = { row: number; values: string[] };

export type CsvResult =
  | { ok: true; records: CsvRecord[] }
  | { ok: false; row: number; message: string };

export type Separator = "," | ";" | "\t";

/** What separates the columns: whatever cuts the first line into the most column names that `known` accepts. */
export function separatorOf(input: string, known: (name: string) => boolean): Separator {
  const line = /^[\r\n]*([^\r\n]*)/.exec(input.replace(/^\uFEFF/, ""))![1];
  let best: Separator = ",";
  let most = 0;
  for (const by of [",", ";", "\t"] as const) {
    const n = line.split(by).filter((name) => known(name.replace(/^\s*"|"\s*$/g, ""))).length;
    if (n > most) [best, most] = [by, n];
  }
  return best;
}

export function parseCsv(input: string, separator: Separator = ","): CsvResult {
  const s = input.startsWith("﻿") ? input.slice(1) : input;
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let quoted = false; // the current value started with a quote
  let inQuotes = false;
  let row = 1;
  let i = 0;
  const n = s.length;

  const endRecord = () => {
    fields.push(field);
    records.push({ row, values: fields });
    fields = [];
    field = "";
    quoted = false;
    row += 1;
  };

  while (i < n) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        const next = s[i];
        if (i < n && next !== separator && next !== "\n" && next !== "\r") {
          return {
            ok: false,
            row,
            message: "a quoted value must be followed by the next column or the end of the row",
          };
        }
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      if (field.length > 0 || quoted) {
        return {
          ok: false,
          row,
          message: 'a quote inside a value needs the whole value in quotes, with "" for the quote',
        };
      }
      inQuotes = true;
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === separator) {
      fields.push(field);
      field = "";
      quoted = false;
      i += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      endRecord();
      i += ch === "\r" && s[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (inQuotes) {
    return { ok: false, row, message: "a quoted value is not closed" };
  }
  if (field !== "" || fields.length > 0 || quoted) endRecord();
  return { ok: true, records };
}

/** True when every value of the record is empty or spaces (a blank spreadsheet row). */
export function isBlank(record: CsvRecord): boolean {
  return record.values.every((v) => v.trim() === "");
}
