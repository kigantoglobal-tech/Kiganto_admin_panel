import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { PersonWork, Scores } from "../_lib/performance";
import { kpiRpc } from "./scorecard-data";

/**
 * The people of the viewer's scope with their rates, by name, and the scores.
 * The database decides both (20261228041000): `scores` is null for everybody
 * but the Founder, the Business Head and HR, and lists only the people whose
 * score the viewer may read. null: the list could not be read.
 */
export async function loadPerformance(): Promise<{
  people: PersonWork[];
  scores: Scores | null;
  /** The scores could not be read. Said only to the three: for anybody else nothing failed. */
  failed: boolean;
} | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const [people, scores] = await Promise.all([
    kpiRpc<PersonWork[]>(supabase, "performance_people"),
    kpiRpc<Scores>(supabase, "performance_scores"),
  ]);
  if (people.error) return null;
  return {
    people: people.data ?? [],
    scores: scores.error ? null : scores.data,
    failed:
      scores.error !== null &&
      ["founder", "business_head", "hr"].includes(me.role),
  };
}
