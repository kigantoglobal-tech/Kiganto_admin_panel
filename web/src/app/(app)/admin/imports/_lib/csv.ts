import type { Problem } from "./contract";

/**
 * CSV files the page offers for download: a template's header row, and the
 * list of problems of a check. Pure functions.
 *
 * Formula injection (P1-T18 security I-3): problem messages and column names
 * can echo what the uploader wrote (`list item "=HYPERLINK(1)" ...`). A cell
 * that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is read as a
 * formula by spreadsheet programs, so it gets a leading apostrophe. Every cell
 * is then quoted as RFC 4180 asks when it holds a comma, a quote or a line end.
 */

const FORMULA_START = /^[=+\-@\t\r]/;

/** One cell, safe to open in a spreadsheet. */
export function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const text = FORMULA_START.test(raw) ? `'${raw}` : raw;
  // Every cell is quoted, so a spreadsheet that splits on ";" (or another
  // list separator) cannot cut a cell and start a formula inside it.
  return `"${text.replaceAll('"', '""')}"`;
}

export function csvLine(cells: readonly (string | number | null)[]): string {
  return cells.map(csvCell).join(",");
}

/** A template: the header row only, as templates/import/<sheet>.csv has it. */
export function templateCsv(columns: readonly string[]): string {
  return `${csvLine(columns)}\r\n`;
}

/** Problems as rows of row, column, problem. Missing row or column is left empty, with a word. */
export function problemsCsv(problems: readonly Problem[]): string {
  const lines = [csvLine(["row", "column", "problem"])];
  for (const problem of problems) {
    lines.push(
      csvLine([
        problem.row ?? "whole file",
        problem.column ?? (problem.row === null ? "" : "whole row"),
        problem.message,
      ]),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

/** A data: URL for an `<a download>` link. */
export function csvDataUrl(csv: string): string {
  return `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
}

/** "people_bad.csv" -> "people_bad-problems.csv". Keeps only safe characters. */
export function problemsFileName(fileName: string): string {
  const base = fileName
    .replace(/\.csv$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .slice(0, 80);
  return `${base || "import"}-problems.csv`;
}
