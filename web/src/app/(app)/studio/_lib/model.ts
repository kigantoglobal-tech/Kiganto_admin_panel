import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import type { AppRole, EnumValue } from "@/lib/enums";
import { isTop } from "@/lib/top";

/**
 * The Studio production rules as the pages show them (docs/02 F13). The
 * database decides: private.guard_studio_items and private.guard_studio_reviews
 * (20261225180000_29_studio.sql) hold the same lists.
 */
export type StudioStage = EnumValue<"studio_stage">;
export type StudioType = EnumValue<"studio_type">;

/** The columns of the board, in the order work moves. Cancelled shows by its filter. */
export const BOARD_STAGES = [
  "brief",
  "scheduled",
  "shoot_generate",
  "edit",
  "internal_review",
  "client_review",
  "changes",
  "delivered",
] as const satisfies readonly StudioStage[];

const NEXT: Readonly<Record<StudioStage, readonly StudioStage[]>> = {
  brief: ["scheduled", "shoot_generate", "edit", "cancelled"],
  scheduled: ["brief", "shoot_generate", "edit", "cancelled"],
  shoot_generate: ["scheduled", "edit", "internal_review", "cancelled"],
  edit: ["shoot_generate", "internal_review", "cancelled"],
  internal_review: [
    "edit",
    "changes",
    "client_review",
    "delivered",
    "cancelled",
  ],
  client_review: ["changes", "delivered", "cancelled"],
  changes: ["shoot_generate", "edit", "internal_review", "cancelled"],
  delivered: ["changes"],
  cancelled: ["brief"],
};

/** Work has not started: the brief may still be open. */
export function beforeProduction(stage: StudioStage): boolean {
  return stage === "brief" || stage === "scheduled" || stage === "cancelled";
}

/** The moves this person may make now; `lead` also cancels and re-opens. */
export function nextStages(
  item: {
    stage: StudioStage;
    brief_ready: boolean | null;
    asset_url: string | null;
    approved_by_id: string | null;
  },
  lead: boolean,
): StudioStage[] {
  if (!lead && (item.stage === "delivered" || item.stage === "cancelled"))
    return [];
  return NEXT[item.stage].filter((to) => {
    if (to === "cancelled") return lead;
    if (!beforeProduction(to) && !item.brief_ready) return false;
    // Both need an internal approval of the files as they are now.
    if (to === "client_review") return item.approved_by_id !== null;
    if (to === "delivered")
      return item.approved_by_id !== null && item.asset_url !== null;
    return true;
  });
}

/** Owned it since production started or put in final files: does not review it or check its handover. */
export function workedOn(
  item: { owner_id: string; worker_ids: string[] | null },
  person: string,
): boolean {
  return item.owner_id === person || (item.worker_ids ?? []).includes(person);
}

/** From client review on the files are fixed for an employee; handed-over files for everyone. */
export function changesFiles(
  stage: StudioStage,
  lead: boolean,
  handedOver: boolean,
): boolean {
  if (stage === "client_review") return lead;
  if (stage === "delivered") return lead && !handedOver;
  return true;
}

const SHOT_TYPES: readonly StudioType[] = [
  "shoot",
  "photo",
  "video",
  "raw_content",
];

export interface BriefFacts {
  type: StudioType;
  category_id: string | null;
  shot_list_url: string | null;
  shoot_date: string | null;
  location: string | null;
}

/** What the brief still needs, in plain words (private.studio_brief_missing). */
export function briefMissing(item: BriefFacts): string[] {
  const missing: string[] = [];
  if (!item.category_id) missing.push("Category");
  if (!item.shot_list_url) missing.push("Brief or shot list link");
  if (SHOT_TYPES.includes(item.type)) {
    if (!item.shoot_date) missing.push("Shoot date");
    if (!item.location?.trim()) missing.push("Location");
  }
  return missing;
}

/** Past its due date and neither delivered nor cancelled (the studio_item_late rule's condition). */
export function isLate(
  item: { stage: StudioStage; due_on: string },
  today: string,
): boolean {
  return (
    item.stage !== "delivered" &&
    item.stage !== "cancelled" &&
    item.due_on < today
  );
}

/** Mirrors the https checks on studio_items: a full link, no user name or password in it (G-07). */
export const HTTPS_LINK = /^https:\/\/[^\s/@]+(\/\S*)?$/i;

const READERS: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "account_manager",
  "team_lead",
  "employee",
];

/** Who opens /studio (docs/04 §3 "Content, ads, SEO, influencer, studio"). UI only: RLS decides (G-04). */
export function studioAccess(role: AppRole): boolean {
  return READERS.includes(role);
}

/** Who files items (docs/04 §3 W on that row). */
export function filesStudioItems(role: AppRole): boolean {
  return (
    isTop(role) ||
    role === "digital_marketing_head" ||
    role === "team_lead" ||
    role === "employee"
  );
}

/** A choice kept in the list even when the reader's list no longer offers it. */
export function withCurrent(
  options: readonly Option[],
  current: Option | null,
): Option[] {
  if (!current || options.some((o) => o.id === current.id)) return [...options];
  return [...options, current];
}
