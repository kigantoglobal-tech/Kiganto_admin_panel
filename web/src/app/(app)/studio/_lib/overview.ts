/**
 * The month of Studio as the overview shows it (docs/02 F6, F13): what the
 * SOW lines of this month plan and what is counted on them. The numbers come
 * from public.department_deliverables; nothing is counted by hand here.
 */

/** One SOW line of a brand in this month. */
export interface StudioLine {
  id: string;
  brand_id: string;
  brand_slug: string;
  brand_name: string;
  service_code: string;
  service: string;
  deliverable: string;
  unit: string | null;
  planned_qty: number | null;
  /** Counted plus correction; null: nothing is counted yet. */
  total_qty: number | null;
  /** The database's own answer, as on the brand's page. */
  behind: boolean;
  /** A newer version of the scope took over this month: its plan is not added twice. */
  replaced: boolean;
}

/** A sum of lines in one unit, or one line. null is not known, never 0 (G-10). */
export interface Count {
  planned: number | null;
  delivered: number | null;
  /** Lines nobody has counted anything on yet. */
  uncounted: number;
  behind: boolean;
}

export interface ServiceOutput extends Count {
  key: string;
  label: string;
}

const sum = (numbers: readonly number[]) =>
  numbers.length === 0 ? null : numbers.reduce((a, b) => a + b, 0);

/** The plan of the scope in force, and the work done on the old scope too. */
export function countOf(lines: readonly StudioLine[]): Count {
  return {
    planned: sum(
      lines.flatMap((l) => (l.replaced ? [] : (l.planned_qty ?? []))),
    ),
    delivered: sum(lines.flatMap((l) => l.total_qty ?? [])),
    uncounted: lines.filter((l) => !l.replaced && l.total_qty === null).length,
    behind: lines.some((l) => l.behind),
  };
}

const unitOf = (line: StudioLine) => line.unit?.trim().toLowerCase() || null;

/**
 * Every service with a line this month. Photos and videos are never one
 * number: a service that is sold in two units has a bar for each (G-11).
 */
export function outputByService(lines: readonly StudioLine[]): ServiceOutput[] {
  const groups = new Map<string, StudioLine[]>();
  for (const line of lines) {
    const key = `${line.service_code}|${unitOf(line) ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  const all = [...groups];
  return all
    .map(([key, own]) => {
      const code = own[0].service_code;
      const units = all.filter(([, l]) => l[0].service_code === code).length;
      return {
        key,
        label:
          units > 1
            ? `${own[0].service}, ${unitOf(own[0]) ?? "no unit given"}`
            : own[0].service,
        ...countOf(own),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** "13/23", or why there is no such number. */
export function countText({ planned, delivered }: Count): string {
  if (delivered === null)
    return planned === null
      ? "Not counted yet"
      : `Not counted yet, plan ${planned}`;
  return planned === null ? `${delivered}, no plan` : `${delivered}/${planned}`;
}

/** How full the bar is; null keeps it empty, because the number is not known. */
export function countPercent({ planned, delivered }: Count): number | null {
  return planned === null || planned === 0 || delivered === null
    ? null
    : (delivered / planned) * 100;
}

export function countTone(count: Count): "accent" | "ok" | "attention" {
  if (count.behind) return "attention";
  const { planned, delivered } = count;
  return planned && delivered !== null && delivered >= planned
    ? "ok"
    : "accent";
}

export interface StudioPackage {
  brand_id: string;
  slug: string;
  name: string;
  lines: StudioLine[];
  /** Studio services without a contract line and without a SOW line; null: could not be read. */
  notTaken: string[] | null;
}

/** What each brand bought this month. Brands behind plan first, then A to Z. */
export function studioPackages(
  lines: readonly StudioLine[],
  services: readonly { code: string; name: string }[] | null,
  /** Brand and service of the contract lines that run. */
  taken: readonly { brand_id: string | null; service_code: string | null }[],
): StudioPackage[] {
  const brands = new Map<string, StudioLine[]>();
  for (const line of lines)
    brands.set(line.brand_id, [...(brands.get(line.brand_id) ?? []), line]);
  const behind = (p: StudioPackage) => p.lines.some((l) => l.behind);
  return [...brands]
    .map(([brand_id, own]) => {
      const has = new Set([
        ...own.map((l) => l.service_code),
        ...taken
          .filter((t) => t.brand_id === brand_id)
          .map((t) => t.service_code),
      ]);
      return {
        brand_id,
        slug: own[0].brand_slug,
        name: own[0].brand_name,
        lines: [...own].sort(
          (a, b) =>
            Number(a.replaced) - Number(b.replaced) ||
            a.deliverable.localeCompare(b.deliverable),
        ),
        notTaken:
          services &&
          services.filter((s) => !has.has(s.code)).map((s) => s.name),
      };
    })
    .sort(
      (a, b) =>
        Number(behind(b)) - Number(behind(a)) || a.name.localeCompare(b.name),
    );
}

/** An open request to replace a running ad (docs/02 F9). */
export interface Replacement {
  handoff_id: string;
  status: "requested" | "accepted";
  asked_at: string;
  due_on: string;
  asked_by: string | null;
  from_department: string;
  brand_id: string;
  /** null: a brand the reader cannot open. */
  brand_name: string | null;
  ad_name: string;
  format: string | null;
  platform: string;
  /** May this person take the next step? null: the database could not say. */
  may: boolean | null;
}

/** A finished item that can go out as the new ad. */
export interface ReadyItem {
  id: string;
  title: string;
  brand_id: string;
  delivered_on: string | null;
}
