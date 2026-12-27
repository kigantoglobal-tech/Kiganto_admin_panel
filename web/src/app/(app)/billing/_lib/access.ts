import type { AppRole } from "@/lib/enums";
import type { InvoiceRow } from "./model";

/**
 * What a role does on /billing (docs/04 §3 "Invoices and payments": Founder,
 * Business Head and Head of Sales read; the Account Manager reads their own
 * brands and marks invoices sent; Finance writes). It only decides what is
 * shown: RLS and the column guards decide every read and write (G-04).
 */
export type BillingAccess = "write" | "send" | "read" | "none";

export function billingAccess(role: AppRole): BillingAccess {
  switch (role) {
    case "finance":
      return "write";
    case "account_manager":
      return "send";
    case "founder":
    case "business_head":
    case "sales_head":
      return "read";
    default:
      return "none";
  }
}

/**
 * What a role corrects on a contract without a deal (docs/04 §3 "Contracts and
 * fees"; the column guard of contracts): the Business Head and the Head of
 * Sales its number, dates, fees and services, Finance its number, GST and
 * payment terms.
 */
export function contractWriter(role: AppRole): "sales" | "finance" | null {
  if (role === "finance") return "finance";
  return role === "business_head" || role === "sales_head" ? "sales" : null;
}

/** Finance and the brand's Account Manager mark an invoice sent. */
export function canMarkSent(access: BillingAccess): boolean {
  return access === "write" || access === "send";
}

/**
 * Taking "sent" back restarts the unpaid alert, so once the due date has
 * passed (India time) only Finance does it. The database decides.
 */
export function canUndoSent(
  access: BillingAccess,
  row: Pick<InvoiceRow, "status" | "due_on">,
  today: string,
): boolean {
  if (row.status !== "sent") return false;
  return (
    access === "write" ||
    (access === "send" && (row.due_on === null || row.due_on >= today))
  );
}

/**
 * Whether a brand page shows its billing tab: never for an internal brand
 * (docs/02 F20, BUILD_PLAN P2-T01), and only for the roles that read billing.
 * The role is not enough: an Account Manager reads only the brands they
 * manage, so the page also asks can_see_brand_fees.
 */
export function showsBrandBilling(
  role: AppRole,
  kind: "client" | "internal",
): boolean {
  return kind !== "internal" && billingAccess(role) !== "none";
}
