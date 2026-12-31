import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { AppRole } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { isTop } from "@/lib/top";

/**
 * /admin/google-sheets (P5 sheets, Q-49, docs/02 F28). The Founder, the
 * Business Head and the Portal Admin connect sheets; the person a tab acts
 * for sees it too, starts it and stops it. UI only: the functions of
 * 20261229000000_52_sheets.sql decide (G-04).
 */
export const connectsSheets = (role: AppRole): boolean =>
  role === "portal_admin" || isTop(role);

/** The tables of this page are not in types/database.ts before it is made again. */
export const untyped = (client: unknown) => client as SupabaseClient;

export const kindSchema = z.object({
  kind: z.string(),
  place: z.number(),
  columns: z.array(z.string()),
  extras: z.array(z.string()),
  shown: z.array(z.string()),
  private_to: z.array(z.string()),
  /** The workbook it stands in: a file is read by everybody who can open it. */
  book: z.enum(["setup", "sales", "money", "daily", "private"]),
});
export const BOOKS = [
  ["daily", "The work of the team"],
  ["sales", "Deals that are not won yet"],
  ["money", "Contracts and money"],
  ["setup", "Set up once"],
] as const;
export type Kind = z.infer<typeof kindSchema>;

export const fileSchema = z.object({
  id: z.string(),
  file_id: z.string(),
  title: z.string().nullable(),
  status: z.enum(["looking", "connected", "failed", "off"]),
  error: z.string().nullable(),
  fails: z.number(),
  last_ok_at: z.string().nullable(),
  prepare: z.array(z.string()).nullable(),
  /** Who can edit it in Google, in words; null until it was looked at. */
  share_note: z.string().nullable(),
  /** Whoever can open it reads more there than in the panel: which tabs, and who. */
  share_warning: z.string().nullable(),
});
export type SheetFile = z.infer<typeof fileSchema>;

export const tabSchema = z.object({
  id: z.string(),
  file_id: z.string(),
  title: z.string(),
  kind: z.string().nullable(),
  department_id: z.string().nullable(),
  person_id: z.string().nullable(),
  status: z.enum([
    "found",
    "checking",
    "ready",
    "first",
    "live",
    "stopped",
    "off",
  ]),
  stopped_for: z.string().nullable(),
  notes: z
    .object({
      used: z.array(z.string()),
      unused: z.array(z.string()),
      missing: z.array(z.string()),
      may_add: z.array(z.string()),
      problem: z.string().nullable(),
    })
    .nullable()
    .catch(null),
  preview: z
    .object({
      rows: z.number(),
      checked: z.number(),
      ok: z.number(),
      problems: z.array(
        z.object({
          row: z.number(),
          status: z.string(),
          text: z.string().nullable(),
        }),
      ),
      /** People who would come in with a leading role, HR, Finance or Portal Admin: named, and confirmed as they stand. */
      leaders: z
        .array(
          z.object({
            row: z.number(),
            email: z.string().nullable(),
            name: z.string().nullable(),
            role: z.string(),
            /** With the role manager or lead: of whom, or of which team or branch. */
            of: z.string().nullish(),
          }),
        )
        .default([]),
      leaders_key: z.string().nullish(),
    })
    .nullable()
    .catch(null),
  rows_total: z.number(),
  saved_at: z.string().nullable(),
});
export type SheetTab = z.infer<typeof tabSchema>;

export const rowSchema = z.object({
  id: z.string(),
  tab_id: z.string(),
  row_no: z.number().nullable(),
  status: z.enum(["incomplete", "waiting", "refused"]),
  message: z.string().nullable(),
});
export type OpenRow = z.infer<typeof rowSchema>;

/** A row that may be a record the panel has already: somebody says which one, or none (sheet_questions). */
export const questionSchema = z.object({
  id: z.string(),
  tab_id: z.string(),
  row_no: z.number().nullable(),
  /** What the row says now. */
  says: z.string(),
  /** Which question it is: an answer counts for no other. */
  question: z.string(),
  choices: z.array(
    z.object({
      record: z.string(),
      row: z.number().nullable(),
      gone: z.boolean(),
      /** What the panel has. */
      text: z.string(),
      /** Another connected sheet has it, and goes on with it. */
      near: z.boolean().default(false),
      /** It was said to be this one before; cancelled: and that one was cancelled in the panel. */
      said: z.boolean().default(false),
      cancelled: z.boolean().default(false),
    }),
  ),
  /** How many more records it may be that this person may not see in the panel. */
  hidden: z.number().default(0),
});
export type Question = z.infer<typeof questionSchema>;

export const countSchema = z.object({
  tab_id: z.string(),
  open: z.number(),
  gone: z.number(),
});
export type RowCount = z.infer<typeof countSchema>;

export interface Choice {
  id: string;
  name: string;
}

/** "client_issues" as people say it. */
export function kindName(kind: string): string {
  const words = kind.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Google's page of the file; the id was checked when it was connected. */
export const sheetHref = (fileId: string): string =>
  `https://docs.google.com/spreadsheets/d/${encodeURIComponent(fileId)}/edit`;

export type Tone = "ok" | "attention" | "critical" | "neutral";

const ERRORS: Readonly<Record<string, string>> = {
  http_403:
    "The panel may not open this sheet. In Google Sheets choose Share, and add the address above as an editor.",
  http_404:
    "The panel cannot find this sheet: it was deleted, or it is not shared with the address above.",
  http_401:
    "Google refused the key. Put a new one into Supabase Vault (docs/12).",
  token_missing: "The Google key is not stored, or only a part of it is.",
  rate_limited:
    "Google asked us to slow down. The sheet is read again in a few minutes.",
  timeout: "Google did not answer. The sheet is read again by itself.",
  network: "Google did not answer. The sheet is read again by itself.",
  too_large: "The sheet is too large to be read. Move old rows to another one.",
  http_400: "Google could not read this file. Is it a Google Sheet?",
  write_refused:
    "The panel may not write in one of the tabs, so its last column is not filled in. Make the address above an editor, and take protections off that tab (Data, Protect sheets and ranges).",
};

/** A short code of the last look, in words. */
export const lookError = (code: string): string =>
  ERRORS[code] ??
  (/^http_5\d\d$/.test(code)
    ? "Google had a fault. The sheet is read again by itself."
    : "The sheet could not be read. It is tried again by itself.");

/** The one line a file leads with. Never "fine" for one that was not read yet (G-10). */
export function fileState(
  file: SheetFile,
  now: Date,
): { label: string; tone: Tone } {
  if (file.status === "off") return { label: "Taken off", tone: "neutral" };
  if (file.status === "failed")
    return { label: "Cannot be read", tone: "critical" };
  if (file.status === "looking" || file.last_ok_at === null)
    return file.error
      ? { label: "Cannot be opened", tone: "critical" }
      : { label: "Being looked at", tone: "attention" };
  // Read every minute: a quarter of an hour without one is a standstill.
  if (now.getTime() - Date.parse(file.last_ok_at) > 15 * 60_000)
    return {
      label: `Not read since ${formatDateTime(file.last_ok_at)}`,
      tone: "critical",
    };
  if (file.error) return { label: "Last look failed", tone: "attention" };
  return { label: "Read live", tone: "ok" };
}

export function tabState(tab: SheetTab): { label: string; tone: Tone } {
  switch (tab.status) {
    case "found":
      return { label: "Not used yet", tone: "neutral" };
    case "checking":
      return { label: "First rows are being checked", tone: "attention" };
    case "ready":
      return { label: "Waiting for the take-over", tone: "attention" };
    case "first":
      return { label: "Being taken over", tone: "attention" };
    case "live":
      return { label: "Live", tone: "ok" };
    case "stopped":
      return { label: "Stopped", tone: "critical" };
    case "off":
      return { label: "Not used", tone: "neutral" };
  }
}

/** Something will change by itself in a moment. */
export const isMoving = (
  files: readonly SheetFile[],
  tabs: readonly SheetTab[],
): boolean =>
  files.some(
    (f) =>
      (f.status === "looking" && !f.error) ||
      (f.status === "connected" && f.prepare !== null),
  ) || tabs.some((t) => t.status === "checking" || t.status === "first");

export const setSchema = z.object({
  tab: z.uuid(),
  kind: z.string().regex(/^[a-z_]{2,40}$/),
  person: z.uuid(),
  department: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
});
