import { requireMe } from "@/lib/auth/require-me";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

export interface AlertSubject {
  /** The brand, or the client of a deal. */
  about: string | null;
  /** The title of the task. */
  record: string | null;
}

interface Row {
  id: string;
  record_type: string;
  record_id: string | null;
  brand: { name: string } | null;
}

/**
 * Whose each alert is. The rules write "Task overdue: KG-927" and "Deal stuck:
 * OPP-206", which says nothing to who does not know the numbers by heart. A
 * name that cannot be read is left out: the alert itself is still true.
 */
export async function subjectsOf(
  supabase: Db,
  rows: readonly Row[],
): Promise<ReadonlyMap<string, AlertSubject>> {
  await requireMe();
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
      ? supabase.from("tasks").select("id, title").in("id", tasks)
      : null,
    deals.length > 0
      ? supabase
          .from("opportunities")
          .select("id, company_name")
          .in("id", deals)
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

/** The same for alerts of which only the id is known (public.home_alerts). */
export async function subjectsOfIds(
  supabase: Db,
  ids: readonly string[],
): Promise<ReadonlyMap<string, AlertSubject>> {
  await requireMe();
  if (ids.length === 0) return new Map();
  const { data } = await supabase
    .from("alerts")
    .select(
      "id, record_type, record_id, brand:brands!alerts_brand_id_fkey(name)",
    )
    .in("id", [...ids]);
  return subjectsOf(supabase, (data ?? []) as unknown as Row[]);
}
