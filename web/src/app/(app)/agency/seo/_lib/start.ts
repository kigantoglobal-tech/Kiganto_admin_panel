import type { Start } from "../../_lib/form-state";

/** The stored rows as the text their forms are filled from (../../_lib/form-state.ts). */
const text = (value: string | number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);

type Nullable<T> = { [K in keyof T]: T[K] | null };

export const siteStart = (
  row: { domain: string } & Nullable<{
    gsc_property: string;
    ga4_property_id: string;
    owner_id: string;
  }>,
): Start => ({
  domain: row.domain,
  gsc_property: text(row.gsc_property),
  ga4_property_id: text(row.ga4_property_id),
  owner_id: text(row.owner_id),
});

export const keywordStart = (row: {
  keyword: string;
  url: string | null;
  target_position: number;
  priority: boolean | null;
  active: boolean;
}): Start => ({
  keyword: row.keyword,
  url: text(row.url),
  target_position: text(row.target_position),
  priority: row.priority ? "on" : "",
  active: row.active ? "yes" : "no",
  // Always empty: a position that is typed is today's, also when it is the
  // same number as last time. The form says what the last one was.
  current_position: "",
});

export const issueStart = (
  row: { title: string } & Nullable<{
    severity: string;
    priority: boolean;
    agreed_for_month: string;
    owner_id: string;
    due_on: string;
    found_on: string;
    status: string;
    fixed_on: string;
  }>,
): Start => ({
  title: row.title,
  severity: row.severity ?? "medium",
  priority: row.priority ? "on" : "",
  agreed_for_month: text(row.agreed_for_month).slice(0, 7),
  owner_id: text(row.owner_id),
  due_on: text(row.due_on),
  found_on: text(row.found_on),
  status: row.status ?? "open",
  fixed_on: text(row.fixed_on),
});
