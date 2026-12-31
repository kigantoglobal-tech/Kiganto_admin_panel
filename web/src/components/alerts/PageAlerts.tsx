import { alertHref } from "@/components/home/model";
import { requireMe } from "@/lib/auth/require-me";
import { activeHref, flattenNav, navForRole, placePath } from "@/lib/nav";
import { API_ROWS, inParts } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import { AlertStrip, type StripAlert } from "./AlertStrip";
import { subjectsOf } from "./subjects";

type Row = StripAlert & {
  link_path: string;
  record_type: string;
  record_id: string | null;
  brand: { name: string } | null;
};

/** More open alerts than this on one page are not read; the box then says "More than". */
const LIMIT = 100;

/** The whole menu: which page an alert belongs to does not depend on who looks. */
const MENU = navForRole("founder");

/**
 * The open alerts of a list page (docs/09 §2), the worst first: those that
 * open this page or a record under it, as the numbers in the menu are counted
 * (components/layout/menu-counts.ts). RLS decides which exist for the person;
 * one somebody is already on, or that sleeps, is not repeated here. Server
 * only: not in this folder's index.
 */
export async function PageAlerts({
  path,
  pageKey,
}: {
  /** The page's address: "/tasks". */
  path: string;
  pageKey: string;
}) {
  await requireMe();
  const supabase = await createClient();
  // The records of Kiganto AI have their addresses under /tech (lib/nav.ts placePath).
  const branches = path === "/ai" || path === "/tech";
  const root = branches ? "/tech" : path;
  let query = supabase
    .from("alerts")
    .select(
      "id, title, detail, severity, state, first_seen_at, link_path, record_type, record_id, brand:brands!alerts_brand_id_fkey(name)",
    )
    .eq("state", "open")
    .or(`link_path.eq.${root},link_path.like.${root}/*`);
  // Those of a page below this one with an entry of its own are left out here: they would take the room of this page's.
  for (const { href } of flattenNav(MENU))
    if (href.startsWith(`${path}/`))
      query = query
        .neq("link_path", href)
        .not("link_path", "like", `${href}/%`);
  const { data, error } = await query
    .order("severity", { ascending: true })
    .order("first_seen_at", { ascending: true })
    // Which of the two branches an alert under /tech is about, only its project says.
    .limit(branches ? API_ROWS : LIMIT + 1);
  if (error || !data) return <Failed />;
  const rows = data as unknown as Row[];

  const ofAi = new Set<string>();
  if (branches) {
    const projects = rows.flatMap((row) =>
      row.record_type === "project" && row.record_id ? [row.record_id] : [],
    );
    for (const part of inParts([...new Set(projects)])) {
      const units = await supabase
        .from("projects")
        .select("id, unit:business_units!inner(code)")
        .in("id", part)
        .eq("unit.code", "ai_studio");
      if (units.error) return <Failed />;
      for (const { id } of units.data) ofAi.add(id);
    }
  }
  const all = rows.filter((row) => {
    const ai = row.record_id !== null && ofAi.has(row.record_id);
    const place = placePath(row.link_path, ai ? "ai_studio" : null);
    return activeHref(place, MENU) === path;
  });
  const here = all.slice(0, LIMIT);
  const hrefs = new Map(
    here.map((row) => [row.id, alertHref(row.link_path, `alert=${row.id}`)]),
  );
  const subjects = await subjectsOf(supabase, here);
  return (
    <AlertStrip
      label="Alerts on this page"
      alerts={here.map((row) => ({ ...row, ...subjects.get(row.id) }))}
      hrefOf={(id) => hrefs.get(id) ?? path}
      pageKey={pageKey}
      more={all.length > LIMIT}
    />
  );
}

function Failed() {
  return (
    <p className="text-muted-foreground text-[13px]">
      The alerts on this page could not be loaded. Try again in a moment.
    </p>
  );
}
