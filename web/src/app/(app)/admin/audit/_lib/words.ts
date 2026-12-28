import { z } from "zod";
import { APP_ROLES, ENUM_VALUES, humanizeEnumValue } from "@/lib/enums";
import { formatDate, formatDateTime, formatRupees } from "@/lib/format";
import { changeText } from "../../alert-rules/_lib/rules";
import {
  type Json,
  keyWords,
  rowToSetting,
  valueText,
} from "../../settings/_lib/settings";

/**
 * An entry of the audit log in plain words (P4-T11): who, what, from, to. The
 * database has already masked personal data and secrets; here they are named
 * as hidden, so nobody takes "[masked]" for a value.
 */

const image = z.record(z.string(), z.unknown()).nullable();
/** An entry without what it held: that comes from audit_images, with today's hidden columns hidden. */
export const headSchema = z.object({
  id: z.number(),
  at: z.string(),
  actor_id: z.string().nullable(),
  actor_role: z.enum(APP_ROLES).nullable(),
  action: z.string(),
  table_name: z.string().nullable(),
  record_id: z.string().nullable(),
  ip: z.unknown(),
  /** Where it was changed when not in the panel: a Google Sheet and its tab. */
  source: z.string().nullish(),
});
export const imagesSchema = z.object({
  id: z.number(),
  before: image,
  after: image,
});
export const entrySchema = headSchema.extend(imagesSchema.shape);
export type Entry = z.infer<typeof entrySchema>;

export const ENTRY_COLUMNS =
  "id, at, actor_id, actor_role, action, table_name, record_id, ip, source";

/** What can happen, as the filter offers it. */
export const ACTIONS: Readonly<Record<string, string>> = {
  insert: "Added",
  update: "Changed",
  delete: "Deleted",
  truncate: "Table emptied",
  sign_in: "Signed in",
  export: "Exported",
  impersonate_view: "Viewed as someone else",
};

const TABLES: Readonly<Record<string, string>> = {
  people_private: "People, private details",
  people_costs: "People costs",
  sows: "SOWs",
  sow_items: "SOW items",
  hr_requests: "HR requests",
  opportunities: "Leads and deals",
  thread_messages: "Remarks, messages",
  thread_participants: "Remarks, people",
  threads: "Remarks",
  message_reactions: "Remarks, reactions",
  employee_onboarding_items: "Joiner checklists",
  joiner_setups: "Joiner sheets",
};

export function tableLabel(table: string): string {
  return TABLES[table] ?? humanizeEnumValue(table).replace(/^Kpi/, "KPI");
}

/** "owner_id" is the Owner, "min_fee" the Min fee. */
export function fieldLabel(column: string): string {
  return column === "id"
    ? "ID"
    : humanizeEnumValue(column.replace(/_ids?$/, "") || column);
}

// ------------------------------------------------------------------ values

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CODE = /^[a-z]+(_[a-z0-9]+)+$/;
const LONGEST = 600;
/** States and kinds, such as "blocked": shown as the panel writes them. */
const STATES: ReadonlySet<string> = new Set(Object.values(ENUM_VALUES).flat());

/** Columns in paise, by table. words.test.ts holds the list equal to the spec. */
export const MONEY: Readonly<Record<string, readonly string[]>> = {
  people_costs: ["monthly_cost"],
  services: ["min_monthly_fee"],
  contracts: ["monthly_fee", "one_time_fee"],
  contract_services: ["monthly_fee", "one_time_fee"],
  opportunities: ["expected_monthly_value"],
  proposals: ["value", "monthly_value"],
  projects: ["value"],
  invoices: ["amount", "gst", "total"],
  payments: ["amount", "tds"],
  budget_plans: ["total"],
  ad_accounts: ["daily_cap", "monthly_budget", "cpl_target", "cpa_target"],
  ad_campaigns: ["daily_budget"],
  ad_creatives: ["spend_28d"],
  influencer_campaigns: ["budget"],
  campaign_creators: ["fee"],
};

/** Names of the people and records the entries mention, by id. */
export type Names = ReadonlyMap<string, string>;

/** One stored value in words. Nothing is ever shown as zero when it is empty (G-10). */
export function valueInWords(
  table: string | null,
  column: string,
  value: unknown,
  names: Names,
  now: Date,
): string {
  if (value === null || value === undefined || value === "") return "Empty";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number")
    return MONEY[table ?? ""]?.includes(column) && Number.isSafeInteger(value)
      ? formatRupees(value)
      : value.toLocaleString("en-IN", { maximumFractionDigits: 10 });
  if (typeof value === "string") {
    if (UUID.test(value))
      return names.get(value) ?? `A record (${value.slice(0, 8)})`;
    if (INSTANT.test(value)) return formatDateTime(value, { now });
    if (DAY.test(value)) return formatDate(value, { now });
    if (
      (CODE.test(value) && !["key", "code", "slug"].includes(column)) ||
      (STATES.has(value) && !NAME_COLUMNS.includes(column))
    )
      return humanizeEnumValue(value);
    return shorten(value);
  }
  if (Array.isArray(value))
    return value.length === 0
      ? "Empty"
      : shorten(
          value
            .map((item) =>
              item !== null && typeof item === "object"
                ? JSON.stringify(item)
                : valueInWords(table, column, item, names, now),
            )
            .join(", "),
        );
  return shorten(JSON.stringify(value));
}

function shorten(text: string): string {
  return text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text;
}

// ------------------------------------------------------------------ fields

export interface FieldChange {
  column: string;
  label: string;
  /** Not set for a record that was added; `to` not for one that was deleted. */
  from?: string;
  to?: string;
  /** The value is hidden in the log, and it changed. */
  hidden?: true;
}

export interface EntryFields {
  changes: FieldChange[];
  /** Columns of this entry whose values the log does not hold. */
  hidden: string[];
  /** Columns that changed along, whose own changes are not recorded. */
  ignored: string[];
}

const MASKED = "[masked]";
const MASKED_CHANGED = "[masked, changed]";
/** Written by the database on every change; when and who is said above. */
const STAMPS = new Set([
  "created_at",
  "created_by",
  "updated_at",
  "updated_by",
]);

const isMasked = (value: unknown) =>
  value === MASKED || value === MASKED_CHANGED;

export function entryFields(
  entry: Entry,
  names: Names,
  now: Date,
  ignored: readonly string[] = [],
): EntryFields {
  const { before, after, table_name: table } = entry;
  const result: EntryFields = { changes: [], hidden: [], ignored: [] };
  const words = (column: string, value: unknown) =>
    valueInWords(table, column, value, names, now);
  for (const column of new Set([
    ...Object.keys(after ?? {}),
    ...Object.keys(before ?? {}),
  ])) {
    if (STAMPS.has(column)) continue;
    const old = before?.[column];
    const value = after?.[column];
    const label = fieldLabel(column);
    if (isMasked(old) || isMasked(value)) {
      result.hidden.push(label);
      const changed =
        value === MASKED_CHANGED ||
        (before !== null &&
          after !== null &&
          isMasked(old) !== isMasked(value));
      if (changed) result.changes.push({ column, label, hidden: true });
      continue;
    }
    if (before && after) {
      if (JSON.stringify(old ?? null) === JSON.stringify(value ?? null))
        continue;
      if (ignored.includes(column)) result.ignored.push(label);
      else
        result.changes.push({
          column,
          label,
          from: words(column, old),
          to: words(column, value),
        });
    } else if (column !== "id" && (value ?? old ?? null) !== null) {
      result.changes.push(
        after
          ? { column, label, to: words(column, value) }
          : { column, label, from: words(column, old) },
      );
    }
  }
  return result;
}

// ---------------------------------------------------------------- the line

/** The name a record carries in its own row; the first that is there. */
const NAME_COLUMNS = [
  "display_name",
  "full_name",
  "name",
  "title",
  "company_name",
  "label",
  "number",
  "key",
  "code",
  "summary",
  "file_name",
  "sheet",
  "provider",
];

/** What the entry is about, in its own words: "Morning digest", "Urban Threads". */
export function recordName(entry: Entry): string | null {
  const row = entry.after ?? entry.before;
  if (!row) return null;
  if (entry.table_name === "settings" && typeof row.key === "string")
    return keyWords({ key: row.key, description: null }).label;
  for (const column of NAME_COLUMNS) {
    const value = row[column];
    if (typeof value === "string" && value !== "" && !isMasked(value))
      return value.length > 120 ? `${value.slice(0, 120)}…` : value;
  }
  return null;
}

/** "changed “Morning digest” in Settings". The person's name stands before it. */
export function actionText(entry: Entry): string {
  const where = entry.table_name ? tableLabel(entry.table_name) : "";
  switch (entry.action) {
    case "sign_in":
      return "signed in";
    case "export":
      return where ? `exported ${where}` : "exported data";
    case "impersonate_view":
      return "viewed the panel as someone else";
    case "truncate":
      return `emptied the table ${where}`;
  }
  const verb =
    entry.action === "insert"
      ? "added"
      : entry.action === "delete"
        ? "deleted"
        : entry.action === "update"
          ? "changed"
          : humanizeEnumValue(entry.action).toLowerCase();
  const name = recordName(entry);
  return name
    ? `${verb} “${name}” in ${where}`
    : `${verb} an entry in ${where || "the panel"}`;
}

/** Settings and alert rules keep values that only their own page can put into words. */
export function ownWords(entry: Entry): string[] | null {
  const { before, after } = entry;
  if (!before || !after) return null;
  if (entry.table_name === "alert_rules")
    return changeText(String(after.code), before, after);
  if (entry.table_name === "settings") {
    const say = (value: Json) =>
      valueText(
        rowToSetting({
          key: String(after.key),
          value,
          description: null,
          rule: null,
          can_edit: false,
          in_use: true,
          changed_at: null,
          changed_by: null,
        }).rule,
        value,
      );
    if (JSON.stringify(before.value) === JSON.stringify(after.value))
      return null;
    return [`${say(before.value as Json)} → ${say(after.value as Json)}`];
  }
  return null;
}
