import type { AppRole } from "@/lib/enums";

/**
 * The Business Head and the Founder: every right and every approval (user
 * decision 2026-12-25, docs/04 §3 note 15; P2-T11). The one place in the web
 * that says who they are: an access helper asks this and then answers as it
 * does for the best-placed role. UI only: public.is_top(), private.holds()
 * and private.approves_own() decide in the database (G-04).
 *
 * Not theirs either: people_private (HR's), other people's daily updates, what
 * the system computes, and their own leave or performance review.
 */
export const TOP_ROLES = ["founder", "business_head"] as const;

export function isTop(role: AppRole): boolean {
  return (TOP_ROLES as readonly AppRole[]).includes(role);
}
