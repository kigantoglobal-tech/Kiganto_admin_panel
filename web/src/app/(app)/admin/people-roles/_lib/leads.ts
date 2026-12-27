import { z } from "zod";
import type { AppRole } from "@/lib/enums";

/**
 * Who leads a department and who heads a unit (P5 loose ends C, docs/04 §7).
 * The database decides who fits and what is wrong (private.lead_misfit,
 * public.lead_posts); here are only the words around it.
 */
export type LeadScope = "department" | "unit";

export interface LeadPost {
  scope: LeadScope;
  id: string;
  name: string;
  unit_name: string;
  /** How many people work there. */
  people: number;
  person_id: string | null;
  person_name: string | null;
  person_role: AppRole | null;
  /** Null when no last day is set, or the reader may not know of it. */
  leaves_on: string | null;
  /** They fit and cannot answer yet: "starts on 5 Feb 2027", "has not signed in yet". */
  hint: string | null;
  /** What is wrong with who leads it, in plain words; null when nothing is. */
  problem: string | null;
  changed_at: string | null;
  changed_by: string | null;
}

export interface LeadChoice {
  person_id: string;
  name: string;
  role: AppRole;
  leaves_on: string | null;
  hint: string | null;
}

/** The Founder and the Business Head set it; HR and the Portal Admin read it. */
export function setsLeads(role: AppRole): boolean {
  return role === "founder" || role === "business_head";
}

export const leadVerb = (scope: LeadScope) =>
  scope === "unit" ? "heads" : "leads";

/** What a problem means for the people who wait for an answer. */
export function problemText(
  post: Pick<LeadPost, "scope" | "problem">,
): string | null {
  if (!post.problem) return null;
  return `${post.problem}. ${
    post.scope === "unit"
      ? "Its alerts go past the head to the Business Head."
      : "Its handoffs, alerts, weekly summary and recurring work reach nobody who can answer."
  }`;
}

export const FOLLOWS: Record<LeadScope, readonly string[]> = {
  department: [
    "Handoffs to the department and approvals that wait for its lead",
    "Alerts of the department, from the next check on, and its weekly summary, which is asked of a Team Lead",
    "Recurring work: the tasks made from tonight on. None are made for a department that the Founder leads",
    "The department's KPIs, and remarks on them",
  ],
  unit: [
    "Alerts of the unit that nobody answered in time",
    "The unit's KPIs, and remarks on them",
    "For a Digital Marketing Head or an Operations Head: everything in the unit",
  ],
};

const id = z.guid();
export const leadSchema = z.object({
  scope: z.enum(["department", "unit"]),
  id,
  person_id: id.or(z.literal("")).transform((v) => v || null),
});
export const leadWas = z.object({ person_id: z.string().nullable() });
