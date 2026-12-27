/**
 * What a repeated save needs on both sides (P5, finding S-1). A lost answer is
 * not a lost save: the first press may have reached the database. So a form
 * that adds a record sends the id of the new row with it, and the same id
 * again until it was answered. The second insert then meets the primary key.
 *
 * It works only for tables that keep a sent id. Tasks, studio items, posts, creators,
 * influencer campaigns, SEO rows, social accounts and the AI and Tech rows get their id from
 * the database (their triggers overwrite a sent one), so their forms ask the
 * person to look first (keep-typed.ts, "look").
 */

/** The form field with the id of the row to add. */
export const ONCE = "once_id";
/** The form field that says an earlier press was never answered. */
export const REPEAT = "after_no_answer";

/** Shown when the second press finds the row of the first one. */
export const SAVED_BEFORE =
  "This was already saved the first time you pressed, without anything you changed since then. Open it to change it. If you change something here and press again, a second one is saved.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** For `.insert({ ...row, ...onceId(values) })`: the id the form sent, if it is one. */
export function onceId(values: Readonly<Record<string, string>>): {
  id?: string;
} {
  const id = values[ONCE];
  return id && UUID.test(id) ? { id } : {};
}

/** The row with this id is there already. A line for the KNOWN lists of the error files. */
export const SAVED_BEFORE_RULE: [RegExp, string] = [
  /duplicate key value violates unique constraint "\w+_pkey"/,
  SAVED_BEFORE,
];

/** The id for this press: the one of the press before, unless that one is settled. */
export function nextOnceId(
  before: Readonly<Record<string, string>>,
  now: Readonly<Record<string, string>>,
  error: string | null | undefined,
): string {
  const kept = before[ONCE];
  const changed = Object.keys({ ...before, ...now }).some(
    (name) =>
      name !== ONCE &&
      name !== REPEAT &&
      (before[name] ?? "") !== (now[name] ?? ""),
  );
  // Told that the first one is saved, and changed since: this is another one.
  if (!kept || (error === SAVED_BEFORE && changed)) return crypto.randomUUID();
  return kept;
}
