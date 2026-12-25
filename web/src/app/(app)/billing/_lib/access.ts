import type { AppRole } from "@/lib/enums";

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

/** Finance and the brand's Account Manager mark an invoice sent. */
export function canMarkSent(access: BillingAccess): boolean {
  return access === "write" || access === "send";
}

/**
 * Whether a brand page shows its billing tab: never for an internal brand
 * (docs/02 F20, BUILD_PLAN P2-T01), and only for the roles that read billing.
 */
export function showsBrandBilling(
  role: AppRole,
  kind: "client" | "internal",
): boolean {
  return kind !== "internal" && billingAccess(role) !== "none";
}
