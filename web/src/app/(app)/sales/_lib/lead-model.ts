import { type EnumValue, enumLabel } from "@/lib/enums";
import type { Stage } from "./stages";

/** Lead intake and routing (P2-T09, docs/02 F2): what a lead's pages share, without the database. */

export type DuplicateReason = "email" | "phone" | "company_name";

/** A deal that looks like the lead. All but lead_id are null when the person may not see that deal. */
export interface Duplicate {
  lead_id: string;
  other_id: string | null;
  code: string | null;
  company_name: string | null;
  stage: Stage | null;
  reasons: DuplicateReason[] | null;
}

/** public.lead_intake_facts: the clocks count working time; minutes below 0 are late, null is done. */
export interface LeadFacts {
  lead_id: string;
  enquiry: string | null;
  assign_due_at: string;
  assign_minutes_left: number | null;
  contact_due_at: string;
  contact_minutes_left: number | null;
}

/** What routing decides about a lead. If one of these changed, an open form is out of date. */
export interface LeadState {
  stage: Stage;
  owner_id: string | null;
  qualification: EnumValue<"qualification"> | null;
  duplicate_of: string | null;
}

export function leadVersion(lead: LeadState): string {
  return [
    lead.stage,
    lead.owner_id ?? "",
    lead.qualification ?? "",
    lead.duplicate_of ?? "",
  ].join("|");
}

/** Leads are routed and disqualified before a call is held; later a deal is lost instead. */
export const isLead = (stage: Stage) =>
  stage === "lead" || stage === "contacted";

const REASONS: Readonly<Record<DuplicateReason, string>> = {
  email: "same email",
  phone: "same phone number",
  company_name: "same company name",
};
export const reasonsText = (reasons: readonly DuplicateReason[]) =>
  reasons.map((reason) => REASONS[reason]).join(", ");

export function duplicateStage(duplicate: Duplicate): string {
  return duplicate.stage ? enumLabel("opp_stage", duplicate.stage) : "";
}

function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/**
 * The working time left. At night a passed deadline can be 0 working minutes
 * late, so the clock on the wall decides whether it is late.
 */
export function timeLeft(
  dueAt: string,
  minutes: number,
  now: Date,
): { text: string; late: boolean } {
  const late = Date.parse(dueAt) < now.getTime();
  const size = duration(Math.abs(minutes));
  if (late)
    return { text: minutes < 0 ? `late by ${size}` : "late", late: true };
  return { text: minutes < 1 ? "due now" : `${size} left`, late: false };
}
