import type { AppRole } from "@/lib/enums";

/**
 * What a role does on /sales (docs/04 §3 "Sales pipeline", "Contracts and
 * fees", "SOW"; §6 for prices and contacts). UI only: RLS, the hidden columns
 * and the sales triggers decide (G-04). The database already returns null for
 * a price or contact the person may not see; these flags let the page say
 * "hidden for your role" instead of "missing" (G-10).
 */
export interface SalesAccess {
  /** Opens /sales at all. Team Leads get only their brief, not the pipeline. */
  see: boolean;
  /** Writes on the deals it can see: moves, calls, growth plans, proposals. */
  edit: boolean;
  /** Names the lead owner (spec: Sales Ops and the Head of Sales). */
  assignOwner: boolean;
  /** Sees the leads that wait for an owner: who assigns them, and the Founder, who reads. */
  seesRouting: boolean;
  /** Names the Account Manager (guard_account_manager). */
  assignManager: boolean;
  /** Contact email and phone of a lead. */
  seesContacts: boolean;
  /** Proposal and contract prices. */
  seesPrices: boolean;
  /**
   * Types the price of a NEW proposal version. A Sales executive files it
   * (spec proposals.value) and cannot read it back (docs/04 §6).
   */
  writesPrices: boolean;
  /** Records when the brief went to the Team Leads (KPI AM-04): the Account Manager. */
  writesBrief: boolean;
  seesContracts: boolean;
  editsContracts: boolean;
  seesSow: boolean;
  /** Only the deal's Account Manager writes a SOW (docs/04 §3). */
  editsSow: boolean;
  /**
   * Approves a SOW before the client signs it (user decision 2026-12-25,
   * Q-15). The amount of a deal is never approved: it is only shown.
   */
  approvesSow: boolean;
}

const has = (role: AppRole, roles: readonly AppRole[]) => roles.includes(role);

export function salesAccess(role: AppRole): SalesAccess {
  const top = has(role, ["founder", "business_head"]);
  const lead = has(role, ["business_head", "sales_head"]);
  const prices = top || has(role, ["sales_head", "finance", "account_manager"]);
  const edit =
    lead || has(role, ["sales_exec", "sales_ops", "account_manager"]);
  return {
    see: edit || has(role, ["founder", "finance"]),
    edit,
    assignOwner: lead || role === "sales_ops",
    seesRouting: top || lead || role === "sales_ops",
    assignManager: lead,
    seesContacts: edit || role === "founder",
    seesPrices: prices,
    writesPrices: edit && (prices || role === "sales_exec"),
    writesBrief: role === "account_manager",
    seesContracts: prices,
    editsContracts: lead,
    seesSow: prices,
    editsSow: role === "account_manager",
    approvesSow: top,
  };
}

export const HIDDEN = "Hidden for your role";
