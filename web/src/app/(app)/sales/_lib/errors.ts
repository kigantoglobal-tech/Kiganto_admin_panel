import { SAVED_BEFORE_RULE } from "@/lib/once";
import type { NextStep } from "./stages";

/** What a sales action answers. A refusal never carries a database detail (G-06). */
export type Saved =
  | { ok: true; message?: string; base?: string }
  | {
      ok: false;
      error: string;
      /** The database's stable code (P2-T02): stage_gate, stale_approval, ... */
      code?: string;
      fields?: Record<string, string>;
      next?: NextStep;
      /** Who is busy then (docs/02 F16). Nothing was saved; the form asks for a reason. */
      clashes?: { lines: string[]; seen: string };
    };

/** The form fields that answer shown clashes: why it is booked anyway, and which ones were shown. */
export const CLASH_REASON = "clash_reason";
export const CLASH_SEEN = "clash_seen";

export type Values = Record<string, string>;

export interface DbError {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

const OWN_CODES = ["P0001", "P0002", "42501"];
/** Postgres's own words and the older guards' "table.column: rule" messages are not for people. */
const TECHNICAL =
  /row-level security|permission denied|docs\/|^[a-z_]+(\.[a-z_, ]+)?:|\b[a-z]+_[a-z_]+\b/;

/**
 * The sales triggers and functions (06_triggers_sales) refuse in plain
 * sentences meant for the page, so those are shown as they are. Anything else
 * gets a general sentence.
 */
export function salesErrorMessage(error: DbError): string {
  const text = (error.message ?? "").trim();
  if (SAVED_BEFORE_RULE[0].test(text)) return SAVED_BEFORE_RULE[1];
  if (OWN_CODES.includes(error.code ?? "") && text && !TECHNICAL.test(text)) {
    return text;
  }
  if (/account_manager_id/.test(text)) {
    return "Only the Business Head or the Head of Sales names the Account Manager.";
  }
  if (error.code === "42501") {
    return "You cannot make this change to this deal.";
  }
  if (error.code === "23505") {
    return "This number is already used. Choose another one.";
  }
  if (
    ["23514", "22P02", "22023", "23502", "23503"].includes(error.code ?? "")
  ) {
    return "Some details are missing or not valid. Check the form and try again.";
  }
  return "This could not be saved. Try again in a moment.";
}

export const CHANGED =
  "Someone changed this after you opened it. What you typed is kept. Check the other values, then save again.";
export const NOT_YOURS =
  "Nothing was saved. This record is no longer there, or you cannot change it.";
