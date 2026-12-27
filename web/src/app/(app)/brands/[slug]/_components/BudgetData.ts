import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { istToday } from "../../../updates/_lib/dates";
import { nameOf, type Person } from "../../_lib/history";
import type { BudgetPlan } from "./BudgetModel";

/** Reads of the Budget plan tab (P3-T10), as the signed-in person (G-04, G-05). */

export interface BudgetLoad {
  /** Newest month first. */
  plans: BudgetPlan[];
  /** The first day of this month in India. */
  thisMonth: string;
  /** Older plans are not shown. */
  cut: boolean;
  /** Offer the forms; the policies and approve_budget_plan() decide. */
  mayEdit: boolean;
  mayApprove: boolean;
}

export const PLAN_LIMIT = 24;
const PERSON = "(full_name, display_name)";

export async function loadBudget(brandId: string): Promise<BudgetLoad | null> {
  await requireMe();
  const supabase = await createClient();
  const [edit, approve, plans] = await Promise.all([
    supabase.rpc("can_edit_insight", { p_brand_id: brandId }),
    supabase.rpc("can_approve_budget_plan", { p_brand_id: brandId }),
    supabase
      .from("budget_plans")
      .select(
        "id, month, total, splits, status, approved_at, created_at, updated_at, " +
          `adder:people!budget_plans_created_by_fkey${PERSON}, changer:people!budget_plans_updated_by_fkey${PERSON}, ` +
          `approver:people!budget_plans_approved_by_fkey${PERSON}`,
      )
      .eq("brand_id", brandId)
      .order("month", { ascending: false })
      .limit(PLAN_LIMIT + 1),
  ]);
  if (plans.error) return null;
  const rows = (plans.data ?? []) as unknown as (Omit<
    BudgetPlan,
    "added_by" | "changed_by" | "approved_by"
  > &
    Record<"adder" | "changer" | "approver", Person | null>)[];
  return {
    plans: rows
      .slice(0, PLAN_LIMIT)
      .map(({ adder, changer, approver, ...plan }) => ({
        ...plan,
        added_by: nameOf(adder),
        changed_by: nameOf(changer),
        approved_by: nameOf(approver),
      })),
    thisMonth: `${istToday().slice(0, 7)}-01`,
    cut: rows.length > PLAN_LIMIT,
    mayEdit: !edit.error && edit.data === true,
    mayApprove: !approve.error && approve.data === true,
  };
}
