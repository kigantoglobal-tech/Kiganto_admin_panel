import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { type FormState, type Start, WAS } from "./form-state";

/** Saving a form over a stored row without overwriting what somebody else saved since (P3-T07; shared since P3-T06). */

/** Browsers send line breaks as CR LF; the database keeps what it was given. */
const plain = (value: string) => value.replace(/\r\n?/g, "\n");

export interface Sent {
  values: Record<string, string>;
  was: Start;
}

export function readForm(formData: FormData): Sent {
  const values: Record<string, string> = {};
  const was: Start = {};
  for (const [name, value] of formData.entries()) {
    if (typeof value !== "string" || name.startsWith("$")) continue;
    if (name.startsWith(WAS)) was[name.slice(WAS.length)] = plain(value);
    else values[name] = plain(value);
  }
  return { values, was };
}

export function check<S extends z.ZodType>(
  schema: S,
  { values }: Sent,
): { data: z.output<S> } | { state: FormState } {
  const parsed = schema.safeParse(values);
  if (parsed.success) return { data: parsed.data };
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  return {
    state: { fields, values, error: fields.id ?? "Check the marked fields." },
  };
}

const STALE =
  "Somebody changed this since you opened the form, so nothing was saved. What you typed is still here.";

type Row = { updated_at: string } & Record<string, unknown>;
export type DbError = { code?: string; message?: string };

/**
 * Saves only the fields the person changed, and only while the stored values
 * of those fields are still the ones the form was opened with. Other fields
 * of the row may have changed meanwhile: they are not touched, so two forms
 * on one row do not refuse each other.
 *
 * The row is read, compared, and written only if it is still the row that was
 * read (updated_at); if it moved in between, it is read and compared again.
 */
export async function saveChanged<R extends object>(
  sent: Sent,
  data: Record<string, unknown> & { id: string },
  form: {
    table: string;
    /** Where the row is read, when not from the table itself (a creator's contact details). */
    view?: string;
    /** The pages to load again after a save. */
    base: string;
    /** Plain words for the database's refusal. */
    errorMessage: (error: DbError | null, what: string) => string;
    columns: string;
    start: (row: R) => Start;
    what: string;
    /** Fields a changed field also rests on: they must not have moved either. */
    rests?: Record<string, readonly string[]>;
    /** The columns to write, when they are not the changed fields themselves. */
    patch?: (changed: readonly string[], row: R) => Record<string, unknown>;
  },
): Promise<FormState> {
  await requireMe();
  const { values, was } = sent;
  const changed = Object.keys(was).filter(
    (name) => (values[name] ?? "") !== was[name],
  );
  if (changed.length === 0)
    return { note: "Nothing was changed, so nothing was saved." };
  const watched = [
    ...new Set(changed.flatMap((n) => [n, ...(form.rests?.[n] ?? [])])),
  ];
  const refusal = `You cannot make this change to this ${form.what}.`;
  const supabase = await createClient();
  let seen: string | null = null;

  for (let turn = 0; turn < 4; turn++) {
    const found = await supabase
      .from((form.view ?? form.table) as "creators")
      .select(`${form.columns}, updated_at`)
      .eq("id", data.id)
      .maybeSingle();
    const row = found.data as unknown as (R & Row) | null;
    if (found.error || !row)
      return {
        error: found.error
          ? form.errorMessage(found.error, form.what)
          : refusal,
        values,
      };
    const now = form.start(row);
    if (watched.some((name) => plain(now[name] ?? "") !== was[name])) {
      revalidatePath(form.base, "layout");
      return { error: STALE, stale: true, latest: now, values };
    }
    // The same row as last time, still not written: a policy says no.
    if (row.updated_at === seen) return { error: refusal, values };
    seen = row.updated_at;

    const patch = form.patch
      ? form.patch(changed, row)
      : Object.fromEntries(changed.map((name) => [name, data[name]]));
    // Contact details cannot be returned from the table, only read from the view.
    const written = (await supabase
      .from(form.table as "creators")
      .update(patch as never)
      .eq("id", data.id)
      .eq("updated_at", row.updated_at)
      .select(form.view ? "id" : form.columns)) as unknown as {
      data: R[] | null;
      error: DbError | null;
    };
    if (written.error)
      return {
        error: form.errorMessage(written.error, form.what),
        values,
      };
    const after = written.data?.[0];
    if (after) {
      revalidatePath(form.base, "layout");
      return {
        saved: true,
        stored: form.start(form.view ? { ...row, ...patch } : after),
      };
    }
  }
  return {
    error: `The ${form.what} could not be saved. Try again in a moment.`,
    values,
  };
}
