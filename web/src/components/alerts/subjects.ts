import { requireMe } from "@/lib/auth/require-me";
import type { createClient } from "@/lib/supabase/server";
import {
  type AlertSubject,
  readSubjects,
  readSubjectsOfIds,
  type SubjectRow,
} from "./subject-names";

/** Whose the alerts of a page are, read on the server as the signed-in person (subject-names.ts). */

type Db = Awaited<ReturnType<typeof createClient>>;

export async function subjectsOf(
  supabase: Db,
  rows: readonly SubjectRow[],
): Promise<ReadonlyMap<string, AlertSubject>> {
  await requireMe();
  return readSubjects(supabase, rows);
}

/** For alerts of which only the id is known (public.home_alerts). */
export async function subjectsOfIds(
  supabase: Db,
  ids: readonly string[],
): Promise<ReadonlyMap<string, AlertSubject>> {
  await requireMe();
  return readSubjectsOfIds(supabase, ids);
}
