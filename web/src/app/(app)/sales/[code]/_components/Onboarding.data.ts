import { requireMe } from "@/lib/auth/require-me";
import type { AppRole, EnumValue } from "@/lib/enums";
import { istDateKey } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { Deal, Names } from "../../_lib/data";

/**
 * The onboarding of a deal (docs/02 F5), read as the signed-in person: RLS and
 * onboarding_checklist() decide what comes back (G-04). The checklist shows
 * the records as they are now, not old ticks.
 */

export interface ChecklistItem {
  id: string;
  item_code: string;
  name: string;
  label: string;
  /** Read from the records by the panel: nobody ticks it. */
  by_panel: boolean;
  status: EnumValue<"checklist_status">;
  /** What the records still miss; the item cannot be done until then. */
  waiting_for: string | null;
  /** "No contract recorded", for people who see contracts. */
  note: string | null;
  na_reason: string | null;
  owner_id: string | null;
  due_on: string | null;
  done_by: string | null;
  done_at: string | null;
  updated_at: string;
}

export interface PlatformAccess {
  id: string;
  platform: string;
  status: string;
  not_needed_reason: string | null;
  requested_at: string | null;
  requested_by: string | null;
  connected_at: string | null;
  connected_by: string | null;
  updated_at: string;
  updated_by: string | null;
}

export interface TeamMember {
  id: string;
  person_id: string;
  role_on_brand: EnumValue<"member_role">;
  department: string | null;
}

export interface OnboardingBrand {
  id: string;
  name: string;
  slug: string;
  account_manager_id: string;
}

export type OnboardingLoad =
  | { state: "error" }
  /** No checklist yet. `choices`: the brands this person may link; null when they may not. */
  | {
      state: "before";
      brand: OnboardingBrand | null;
      choices: { id: string; name: string }[] | null;
    }
  /**
   * The deal has a brand this person does not open (docs/04 §3). `mine`: they
   * are the deal's Account Manager, and the brand has another one.
   */
  | { state: "hidden"; mine: boolean }
  | {
      state: "started";
      brand: OnboardingBrand;
      items: ChecklistItem[];
      platforms: PlatformAccess[];
      team: TeamMember[];
      names: Names;
      /** Writes the brand (can_edit_brand). */
      mayEdit: boolean;
    };

const writesBrand = (
  role: AppRole,
  me: string,
  brand: OnboardingBrand | null,
) =>
  ["founder", "business_head", "sales_head"].includes(role) ||
  (role === "account_manager" && brand?.account_manager_id === me);

export async function loadOnboarding(deal: Deal): Promise<OnboardingLoad> {
  const me = await requireMe();
  const db = await createClient();
  const [brandRow, checklist] = deal.brand_id
    ? await Promise.all([
        db
          .from("brands")
          .select("id, name, slug, account_manager_id")
          .eq("id", deal.brand_id)
          .maybeSingle(),
        db.rpc("onboarding_checklist", { p_opportunity_id: deal.id }),
      ])
    : [null, null];
  if (brandRow?.error || checklist?.error) return { state: "error" };
  const brand = (brandRow?.data ?? null) as OnboardingBrand | null;
  if (deal.brand_id && !brand)
    return {
      state: "hidden",
      mine:
        me.role === "account_manager" &&
        deal.account_manager_id === me.person.id,
    };
  const items = (checklist?.data ?? []) as unknown as ChecklistItem[];

  if (!brand || items.length === 0) {
    // Those who write both the deal and the brand (link_deal_brand).
    const mayLink =
      deal.stage !== "onboarding" &&
      ["founder", "business_head", "sales_head", "account_manager"].includes(
        me.role,
      ) &&
      (brand === null || writesBrand(me.role, me.person.id, brand));
    if (!mayLink) return { state: "before", brand, choices: null };
    let query = db
      .from("brands")
      .select("id, name")
      .eq("kind", "client")
      .order("name")
      .limit(1000);
    if (me.role === "account_manager")
      query = query.eq("account_manager_id", me.person.id);
    const choices = await query;
    if (choices.error) return { state: "error" };
    return {
      state: "before",
      brand,
      choices: (choices.data ?? []) as { id: string; name: string }[],
    };
  }

  // On the brand today, as private.on_brand_now counts it.
  const today = istDateKey(new Date());
  const [access, members] = await Promise.all([
    db
      .from("platform_access")
      .select(
        "id, platform, status, not_needed_reason, requested_at, requested_by, connected_at, connected_by, updated_at, updated_by",
      )
      .eq("brand_id", brand.id)
      .order("created_at", { ascending: true })
      .order("platform", { ascending: true }),
    db
      .from("brand_members")
      .select(
        "id, person_id, role_on_brand, from_date, to_date, department:departments(name)",
      )
      .eq("brand_id", brand.id)
      .in("role_on_brand", ["account_manager", "team_lead"])
      .lte("from_date", today)
      .or(`to_date.is.null,to_date.gte.${today}`)
      .order("role_on_brand", { ascending: true })
      .limit(100),
  ]);
  if (access.error || members.error) return { state: "error" };
  const platforms = (access.data ?? []) as unknown as PlatformAccess[];
  const team = (
    (members.data ?? []) as unknown as (Omit<TeamMember, "department"> & {
      department: { name: string } | null;
    })[]
  ).map((row) => ({
    id: row.id,
    person_id: row.person_id,
    role_on_brand: row.role_on_brand,
    department: row.department?.name ?? null,
  }));

  const ids = [
    brand.account_manager_id,
    ...items.flatMap((item) => [item.owner_id, item.done_by]),
    ...platforms.flatMap((row) => [
      row.requested_by,
      row.connected_by,
      row.updated_by,
    ]),
    ...team.map((row) => row.person_id),
  ].filter((id): id is string => id !== null);
  const people = await db
    .from("people")
    .select("id, full_name, display_name")
    .in("id", [...new Set(ids)]);
  const names: Names = {};
  for (const row of people.data ?? [])
    names[row.id] = row.display_name || row.full_name;

  return {
    state: "started",
    brand,
    items,
    platforms,
    team,
    names,
    mayEdit: writesBrand(me.role, me.person.id, brand),
  };
}
