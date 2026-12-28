import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

/**
 * Whose an alert is, for the server (subjects.ts) and the browser (data.ts).
 * The rules write "Task overdue: KG-927" and "Deal stuck: OPP-206", which says
 * nothing to who does not know the numbers by heart.
 */
export interface AlertSubject {
  /** The brand, or the client of a deal. */
  about: string | null;
  /** The title of the task. */
  record: string | null;
}

export interface SubjectRow {
  id: string;
  record_type: string;
  record_id: string | null;
  brand: { name: string } | null;
}

type Db = SupabaseClient<Database>;

/** "Bloom Skincare: Task overdue: KG-927". Not repeated when the title names it already. */
export const aboutTitle = (title: string, about?: string | null): string =>
  about && !title.includes(about) ? `${about}: ${title}` : title;

/** The same with the title of the task behind it, where there is only one line for all. */
export const wholeTitle = (
  title: string,
  subject?: Partial<AlertSubject> | null,
): string =>
  `${aboutTitle(title, subject?.about)}${
    subject?.record && !title.includes(subject.record)
      ? ` · ${subject.record}`
      : ""
  }`;

/** A name that cannot be read is left out: the alert itself is still true. */
export async function readSubjects(
  db: Db,
  rows: readonly SubjectRow[],
): Promise<Map<string, AlertSubject>> {
  const ids = (type: string) => [
    ...new Set(
      rows.flatMap((row) =>
        row.record_type === type && row.record_id ? [row.record_id] : [],
      ),
    ),
  ];
  const tasks = ids("task");
  const deals = ids("opportunity");
  const [titles, clients] = await Promise.all([
    tasks.length > 0
      ? db.from("tasks").select("id, title").in("id", tasks)
      : null,
    deals.length > 0
      ? db.from("opportunities").select("id, company_name").in("id", deals)
      : null,
  ]);
  const title = new Map((titles?.data ?? []).map((t) => [t.id, t.title]));
  const client = new Map(
    (clients?.data ?? []).map((d) => [d.id, d.company_name]),
  );
  return new Map(
    rows.map((row) => {
      const key = row.record_id ?? "";
      return [
        row.id,
        {
          about: row.brand?.name ?? client.get(key) ?? null,
          record: title.get(key) ?? null,
        },
      ];
    }),
  );
}

/** The same for alerts of which only the id is known. */
export async function readSubjectsOfIds(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, AlertSubject>> {
  if (ids.length === 0) return new Map();
  const { data } = await db
    .from("alerts")
    .select(
      "id, record_type, record_id, brand:brands!alerts_brand_id_fkey(name)",
    )
    .in("id", [...ids]);
  return readSubjects(db, (data ?? []) as unknown as SubjectRow[]);
}
