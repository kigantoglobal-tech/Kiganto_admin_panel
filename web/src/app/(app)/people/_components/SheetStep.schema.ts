import { z } from "zod";

/**
 * The Google Sheet of a person (P1-T22, docs/02 F28, docs/09 §8 step 5): the
 * column model shared by step 5 of the joiner panel, the sheet view in the
 * progress panel and the person's card on Home. Pure: no database, no React.
 *
 * The database decides every rule again (sheets.check_choice and the
 * work_sheet_columns guard, migration 20261224500000_07_sheets.sql): required
 * template columns stay on, names are unique, at most 20 columns of HR's own,
 * a list needs 1 to 50 choices.
 */

export const COLUMN_TYPES = [
  "text",
  "number",
  "money",
  "date",
  "yes_no",
  "list",
] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export const COLUMN_TYPE_LABEL: Readonly<Record<ColumnType, string>> = {
  text: "Text",
  number: "Number",
  money: "Amount in rupees",
  date: "Date",
  yes_no: "Yes or no",
  list: "Pick from a list",
};

export interface TemplateColumn {
  col_key: string;
  label: string;
  col_type: ColumnType;
  required: boolean;
  options: string[] | null;
}

export interface CustomColumn {
  label: string;
  col_type: ColumnType;
  required: boolean;
  options: string[] | null;
}

/** joiner_setups.sheet_columns: the optional template columns turned off and HR's own columns. */
export interface SheetChoice {
  off: string[];
  custom: CustomColumn[];
}

export const MAX_CUSTOM = 20;
export const MAX_OPTIONS = 50;
export const ROW_ID_HEADER = "_row_id";

const label = z
  .string()
  .trim()
  .min(1, "Name the column")
  .max(60, "Keep the column name to 60 characters")
  .refine((s) => s.toLowerCase() !== ROW_ID_HEADER, "That name is taken");

export const customColumnSchema = z
  .strictObject({
    label,
    col_type: z.enum(COLUMN_TYPES),
    required: z.boolean(),
    options: z
      .array(z.string().trim().min(1).max(60))
      .max(MAX_OPTIONS)
      .nullable(),
  })
  .refine(
    (c) =>
      c.col_type !== "list" || (c.options !== null && c.options.length >= 1),
    { message: "Add the choices of the list", path: ["options"] },
  );

export const sheetChoiceSchema = z.strictObject({
  off: z.array(z.string().min(1).max(60)).max(60),
  custom: z.array(customColumnSchema).max(MAX_CUSTOM),
});

/** A Google Sheets link (or empty for a new sheet), as the database checks it. */
export const SHEET_LINK =
  /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]{20,120}(?:[/?#].*)?$/;

export function isSheetLink(link: string): boolean {
  return SHEET_LINK.test(link.trim());
}

/** The stored choice, read safely: anything that does not fit is dropped. */
export function parseChoice(raw: unknown): SheetChoice {
  const parsed = sheetChoiceSchema.safeParse({
    off: (raw as { off?: unknown } | null)?.off ?? [],
    custom: (raw as { custom?: unknown } | null)?.custom ?? [],
  });
  return parsed.success ? parsed.data : { off: [], custom: [] };
}

/** The choice as the database stores it: no empty lists. */
export function choiceForSave(choice: SheetChoice): SheetChoice | null {
  if (choice.off.length === 0 && choice.custom.length === 0) return null;
  return {
    off: choice.off,
    custom: choice.custom.map((c) => ({
      ...c,
      options: c.col_type === "list" ? c.options : null,
    })),
  };
}

/** The header row the sheet will get: kept template columns, then HR's own; the row id column is hidden. */
export function headerPreview(
  template: readonly TemplateColumn[],
  choice: SheetChoice,
): { label: string; required: boolean; custom: boolean }[] {
  return [
    ...template
      .filter((c) => c.required || !choice.off.includes(c.col_key))
      .map((c) => ({ label: c.label, required: c.required, custom: false })),
    ...choice.custom.map((c) => ({
      label: c.label,
      required: c.required,
      custom: true,
    })),
  ];
}

/** The first problem with a choice, in the database's words, or null. */
export function choiceProblem(
  template: readonly TemplateColumn[],
  choice: SheetChoice,
): string | null {
  const required = new Set(
    template.filter((c) => c.required).map((c) => c.col_key),
  );
  if (choice.off.some((k) => required.has(k)))
    return "Required columns cannot be turned off";
  if (choice.custom.length > MAX_CUSTOM)
    return `At most ${MAX_CUSTOM} columns of your own`;
  const names = headerPreview(template, choice).map((c) =>
    c.label.trim().toLowerCase(),
  );
  if (new Set(names).size !== names.length)
    return "Column names must be unique";
  for (const c of choice.custom) {
    const r = customColumnSchema.safeParse(c);
    if (!r.success) return r.error.issues[0]?.message ?? "Check the column";
  }
  return null;
}

/** Choices typed one per line or comma separated. */
export function splitOptions(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter((s) => s !== ""),
    ),
  ].slice(0, MAX_OPTIONS);
}

/** Column number to letters: 1 = A, 27 = AA (shown next to each column). */
export function colLetter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

/** work_sheets.status in words. */
export function sheetStatusText(
  status: string | null,
  setupBy: string | null,
  requested: boolean,
): string {
  switch (status) {
    case "created":
      return "Made and read every 15 minutes";
    case "linked":
      return "Linked and read every 15 minutes";
    case "sync_error":
      return "Could not be read: Kiganto OS tries again every 15 minutes";
    case "archived":
      return "Archived: read only";
    case "pending":
      return requested
        ? "Being made: ready within 15 minutes"
        : setupBy === "joiner"
          ? "Waiting for the person to make it at first sign-in"
          : "Not made yet";
    default:
      return "Status not known";
  }
}

export interface CellError {
  col_key: string;
  message: string;
  /** What was typed in the cell (60 characters at most); absent when it was empty. */
  raw?: string;
}

/** work_sheet_rows.errors, read safely. */
export function parseErrors(raw: unknown): CellError[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (e): e is CellError =>
        typeof e === "object" &&
        e !== null &&
        typeof (e as CellError).col_key === "string" &&
        typeof (e as CellError).message === "string",
    )
    .slice(0, 60)
    .map((e) => ({
      col_key: e.col_key,
      message: e.message,
      ...(typeof e.raw === "string" && e.raw !== ""
        ? { raw: e.raw.slice(0, 60) }
        : {}),
    }));
}
