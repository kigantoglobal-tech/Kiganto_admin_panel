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

/** What a press sent, kept in the state of the form (keep-typed.ts); it never goes to the server. */
export const SENT = "sent_before";

/** Text as a person sees it: a browser may send line ends as CR LF, and blanks at an end do not show. */
const plain = (value: string) =>
  value
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+$/gm, "")
    .trim();

/**
 * Everything a press sends, as one text to compare with the next press: every
 * value of a name (several boxes may share one), a file by its name, size and
 * date. Empty and missing are the same.
 */
export function sentText(data: FormData | Readonly<Record<string, string>>) {
  const entries: [string, FormDataEntryValue][] =
    data instanceof FormData ? [...data.entries()] : Object.entries(data);
  return JSON.stringify(
    entries
      .filter(
        ([name]) => ![ONCE, REPEAT, SENT].includes(name) && name[0] !== "$",
      )
      .map(([name, value]) => [
        name,
        typeof value === "string"
          ? plain(value)
          : value.size > 0
            ? `${value.name}|${value.size}|${value.lastModified}`
            : "",
      ])
      .filter(([, value]) => value !== "")
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

/** The id for this press: the one of the press before, unless that one is settled. */
export function nextOnceId(
  before: Readonly<Record<string, string>>,
  sent: string,
  error: string | null | undefined,
): string {
  const kept = before[ONCE];
  // Told that the first one is saved, and changed since: this is another one.
  if (!kept || (error === SAVED_BEFORE && before[SENT] !== sent))
    return crypto.randomUUID();
  return kept;
}
