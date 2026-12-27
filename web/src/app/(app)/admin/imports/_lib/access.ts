import type { AppRole } from "@/lib/enums";

/**
 * Who sees /admin/imports (docs/04 §3, "Integrations, imports, sync runs"):
 * HR imports people, staff costs and holidays, Finance imports billing and staff
 * costs, the Portal Admin reads and writes, and (P1-T24, user decision
 * 2026-12-24) the leads and heads load brands and brand members. The Founder
 * and the Business Head load every sheet but people_private (P2-T11). Everyone else gets the no-access panel.
 *
 * UI only (G-04): which sheet a person may load is decided in the database
 * (private.import_may_load, through import_start and RLS on `imports`), and
 * the page offers only the sheets the function's GET /templates marks
 * `may_upload`, which mirrors that rule. Every row is then written as the
 * person, so they load only the rows they may already write.
 *
 * Since P1-T24 no role only reads the page (the Founder and the Business
 * Head load the brand sheets), so importsAccess never answers "read"; the
 * workspace keeps its read-only mode.
 */
export type ImportsAccess = "upload" | "read" | "none";

const UPLOADERS: readonly AppRole[] = [
  "portal_admin",
  "hr",
  "finance",
  // P1-T24: brands.csv and brand_members.csv
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "account_manager",
  "team_lead",
];

/** The roles whose history shows every import, not only their own (imports_select). */
const READ_EVERY_IMPORT: readonly AppRole[] = [
  "founder",
  "business_head",
  "portal_admin",
];

export function importsAccess(role: AppRole): ImportsAccess {
  if (UPLOADERS.includes(role)) return "upload";
  return "none";
}

export function readsEveryImport(role: AppRole): boolean {
  return READ_EVERY_IMPORT.includes(role);
}
