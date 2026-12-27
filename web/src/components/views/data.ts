import { createClient } from "@/lib/supabase/browser";
import { filtersOf, type SavedView, type ViewPage } from "./model";

/**
 * Saved views, read and written in the browser as the signed-in person. The
 * policies decide: their own, and those shared with a department of theirs;
 * they change only their own, and only a Team Lead, the Business Head and the
 * Founder share. A view is taken away, never deleted (G-02).
 */
export class ViewsError extends Error {
  override name = "ViewsError";
}

const table = () => createClient().from("saved_views");

interface Row {
  id: string;
  person_id: string;
  name: string;
  filters: unknown;
  shared: boolean | null;
}

export async function loadViews(
  page: ViewPage,
  meId: string,
): Promise<SavedView[]> {
  const { data, error } = await table()
    .select("id, person_id, name, filters, shared")
    .eq("page_key", page)
    // The generated types get this column with the next run of gen types.
    .is("removed_at" as "id", null)
    .order("name")
    .limit(200);
  if (error || !data)
    throw new ViewsError("The saved views could not be loaded.");
  return (data as Row[])
    .map((row) => ({
      id: row.id,
      name: row.name,
      filters: filtersOf(
        page,
        row.filters && typeof row.filters === "object"
          ? (row.filters as Record<string, unknown>)
          : {},
      ),
      shared: row.shared === true,
      mine: row.person_id === meId,
    }))
    .sort((a, b) => Number(b.mine) - Number(a.mine));
}

const NOT_SAVED = "That did not work. Nothing was changed.";
const NO_ANSWER =
  "No answer came, so it may or may not have been saved. Close this window and open it again to see.";

function words(error: { code?: string } | null, name?: string): string {
  if (error?.code === "23505" && name)
    return `You already have a view called ${name} here. Choose another name.`;
  if (error?.code === "42501")
    return "Only a Team Lead, the Business Head or the Founder shares a view.";
  return error?.code ? NOT_SAVED : NO_ANSWER;
}

export async function addView(input: {
  page: ViewPage;
  meId: string;
  name: string;
  filters: Record<string, string>;
  shared: boolean;
}): Promise<void> {
  const { error } = await table().insert({
    person_id: input.meId,
    page_key: input.page,
    name: input.name,
    filters: input.filters,
    // Left out unless asked for: only some may set it.
    ...(input.shared ? { shared: true } : {}),
  });
  if (error) throw new ViewsError(words(error, input.name));
}

async function change(
  view: SavedView,
  values: Record<string, unknown>,
): Promise<void> {
  const { data, error } = await table()
    .update(values as { name: string })
    .eq("id", view.id)
    // As it was read: an older window does not undo a newer change.
    .eq("name", view.name)
    .is("removed_at" as "id", null)
    .select("id");
  if (error)
    throw new ViewsError(
      words(error, typeof values.name === "string" ? values.name : undefined),
    );
  if (!data || data.length === 0)
    throw new ViewsError(
      "This view was changed somewhere else. Close this window and open it again.",
    );
}

export const renameView = (view: SavedView, name: string) =>
  change(view, { name });
export const shareView = (view: SavedView, shared: boolean) =>
  change(view, { shared });
export const takeAwayView = (view: SavedView) =>
  change(view, { removed_at: new Date().toISOString() });
