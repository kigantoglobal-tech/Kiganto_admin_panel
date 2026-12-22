"use server";

import { z } from "zod";
import { getMe, MeUnavailableError } from "@/lib/auth/me";
import { createClient } from "@/lib/supabase/server";
import {
  searchHref,
  searchQuerySchema,
  searchRowSchema,
  type SearchResponse,
} from "./search-results";

/** Rows per kind asked of the database (it allows 1 to 10). */
const PER_KIND = 5;

/**
 * The command palette search (docs/09 §3). A Server Function can be called by
 * anyone who can send a POST, so it checks the session itself: no person
 * behind the session (getMe() null: signed out, not linked or exited) gets
 * no_access and no database call. The search runs as the signed-in person
 * (SECURITY INVOKER), so RLS decides every row; nothing here widens or
 * narrows it. No cookies are read inside "use cache" (nothing is cached).
 */
export async function searchRecords(query: unknown): Promise<SearchResponse> {
  const parsed = searchQuerySchema.safeParse(query);
  if (!parsed.success) return { status: "ok", results: [] };

  try {
    const me = await getMe();
    if (me === null) return { status: "no_access" };
  } catch (error) {
    if (error instanceof MeUnavailableError) return { status: "error" };
    throw error;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("search_records", {
    p_query: parsed.data,
    p_limit: PER_KIND,
  });
  // Only a status goes back: database messages are never shown (G-06).
  if (error) return { status: "error" };

  const rows = z.array(searchRowSchema).safeParse(data);
  if (!rows.success) return { status: "error" };
  return {
    status: "ok",
    results: rows.data.map((row) => ({ ...row, href: searchHref(row) })),
  };
}
