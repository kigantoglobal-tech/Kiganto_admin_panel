import type { AppRole } from "@/lib/enums";

/**
 * Who sees /admin/imports (docs/04 §3, "Integrations, imports, sync runs"):
 * the Founder and the Business Head read, HR imports people and staff costs,
 * Finance imports billing and staff costs, the Portal Admin reads and writes.
 * Everyone else gets the no-access panel.
 *
 * UI only (G-04): which sheet a person may load is decided by RLS on
 * `imports` (P1-T04 round 2), and the page offers only the sheets the
 * function's GET /templates marks `may_upload`, which mirrors that rule.
 */
export type ImportsAccess = "upload" | "read" | "none";

const UPLOADERS: readonly AppRole[] = ["portal_admin", "hr", "finance"];
const READERS: readonly AppRole[] = ["founder", "business_head"];

export function importsAccess(role: AppRole): ImportsAccess {
  if (UPLOADERS.includes(role)) return "upload";
  if (READERS.includes(role)) return "read";
  return "none";
}
