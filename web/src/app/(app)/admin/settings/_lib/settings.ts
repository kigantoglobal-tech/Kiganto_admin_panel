import { z } from "zod";
import { type AppRole, humanizeEnumValue } from "@/lib/enums";
import {
  formatDate,
  formatRupees,
  parseRupees,
  toRupeesString,
} from "@/lib/format";

/**
 * /admin/settings (P4-T11): what the page knows about a settings key. The keys,
 * their limits and who may change them come from public.settings_overview();
 * the database checks every value (private.setting_problem) and says what is
 * wrong. Here are only the words, and the way from a field to a value.
 */

/** docs/09 §4 /admin/*: Admin, Founder, Business Head. UI only (G-04). */
export function readsAdminConfig(role: AppRole): boolean {
  return ["founder", "business_head", "portal_admin"].includes(role);
}

export type Json =
  string | number | boolean | null | Json[] | { [key: string]: Json };

const jsonSchema: z.ZodType<Json> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonSchema),
    z.record(z.string(), jsonSchema),
  ]),
);
export { jsonSchema };

// ------------------------------------------------------------------- rules

/** What a value may be: private.setting_rule in the migration lists the types. */
export type Rule =
  | { type: "time" }
  /** A day, "2027-01-04"; empty is stored as "". */
  | { type: "date" }
  | { type: "timezone" }
  | { type: "yes_no" }
  | { type: "weekday" }
  | { type: "code" }
  | { type: "text"; max: number }
  | { type: "number"; min?: number; max?: number; unit?: string }
  | { type: "money"; min?: number; max?: number }
  | { type: "choice"; options: (string | number)[] }
  | { type: "group"; fields: { name: string; rule: Rule }[] }
  | { type: "list"; max: number; item: Rule }
  /** Nothing is known about it: typed as JSON. */
  | { type: "json" };

const ruleSchema: z.ZodType<Rule> = z.lazy(() =>
  z.union([
    z.object({
      type: z.enum(["time", "date", "timezone", "yes_no", "weekday", "code"]),
    }),
    z.object({ type: z.literal("text"), max: z.number() }),
    z.object({
      type: z.literal("number"),
      min: z.number().optional(),
      max: z.number().optional(),
      unit: z.string().optional(),
    }),
    z.object({ type: z.literal("money"), min: z.number(), max: z.number() }),
    z.object({
      type: z.literal("choice"),
      options: z.array(z.union([z.string(), z.number()])),
    }),
    z.object({
      type: z.literal("group"),
      fields: z.array(z.object({ name: z.string(), rule: ruleSchema })),
    }),
    z.object({ type: z.literal("list"), max: z.number(), item: ruleSchema }),
  ]),
) as z.ZodType<Rule>;

export const settingSchema = z.object({
  key: z.string(),
  value: jsonSchema,
  description: z.string().nullable(),
  rule: z.unknown(),
  can_edit: z.boolean(),
  in_use: z.boolean(),
  changed_at: z.string().nullable(),
  changed_by: z.string().nullable(),
});
export type Setting = Omit<z.infer<typeof settingSchema>, "rule"> & {
  rule: Rule;
  /** False for a key this page and the database have no limits for yet. */
  known: boolean;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A key without a rule: the fields follow the value it has now. */
export function inferRule(value: Json): Rule {
  if (typeof value === "boolean") return { type: "yes_no" };
  if (typeof value === "number") return { type: "number" };
  if (typeof value === "string")
    return CLOCK.test(value) ? { type: "time" } : { type: "text", max: 2000 };
  if (Array.isArray(value) && value.length > 0)
    return { type: "list", max: 200, item: inferRule(value[0]) };
  if (value !== null && !Array.isArray(value) && Object.keys(value).length > 0)
    return {
      type: "group",
      fields: Object.keys(value).map((name) => ({
        name,
        rule: inferPart(name, value[name]),
      })),
    };
  return { type: "json" };
}

/** A part whose name says more than its value does: "..._paise" is money. */
function inferPart(name: string, value: Json): Rule {
  if (name.endsWith("_paise") && Number.isSafeInteger(value))
    return { type: "money" };
  if (name === "weekday" && typeof value === "number")
    return { type: "weekday" };
  return inferRule(value);
}

/** Does the stored value have the shape the rule says? If not, the fields follow the value. */
function fits(rule: Rule, value: Json): boolean {
  switch (rule.type) {
    case "yes_no":
      return typeof value === "boolean";
    case "number":
    case "money":
    case "weekday":
      return typeof value === "number";
    case "choice":
      return typeof value === "string" || typeof value === "number";
    case "group":
      return (
        value !== null && typeof value === "object" && !Array.isArray(value)
      );
    case "list":
      return Array.isArray(value);
    case "json":
      return true;
    default:
      return typeof value === "string";
  }
}

/** The rule as the fields need it: with the parts a later task has added to the value. */
export function rowToSetting(row: z.infer<typeof settingSchema>): Setting {
  const parsed = ruleSchema.safeParse(row.rule);
  let rule: Rule =
    parsed.success && fits(parsed.data, row.value)
      ? parsed.data
      : inferRule(row.value);
  if (rule.type === "group") {
    const value = row.value as Record<string, Json>;
    const has = new Set(rule.fields.map((field) => field.name));
    rule = {
      ...rule,
      fields: [
        ...rule.fields,
        ...Object.keys(value)
          .filter((name) => !has.has(name))
          .map((name) => ({ name, rule: inferPart(name, value[name]) })),
      ],
    };
  }
  return { ...row, rule, known: row.key in KEYS };
}

// ------------------------------------------------------------------- words

export const SUBJECTS = [
  "Working time",
  "Updates and summaries",
  "Clients and delivery",
  "Sales",
  "Remarks and notifications",
  "People",
  "Money",
  "Advertising",
  "Google Sheets",
  "Other",
] as const;
export type Subject = (typeof SUBJECTS)[number];

interface KeyWords {
  subject: Subject;
  label: string;
  meaning: string;
  affects: string;
  /** Nothing reads this key: what holds instead. It is shown, not changed. */
  fixed?: string;
}

/** A key that is not here shows under Other, with the description the database has. */
export const KEYS: Readonly<Record<string, KeyWords>> = {
  timezone: {
    subject: "Working time",
    label: "Time zone",
    meaning: "The time zone in which the company's days and times are counted.",
    affects:
      "Every cut-off, due time, reminder and working-hour count. The panel itself always shows India time, and access after a last day or a cover always ends with the day in India, so keep Asia/Kolkata unless the company moves.",
  },
  working_hours: {
    subject: "Working time",
    label: "Office hours",
    meaning: "When a working day starts and ends. It lasts at least 4 hours.",
    affects:
      "Every reply time that is counted in working hours or working days: client issues, defects, leads, remarks, HR requests and alert steps.",
  },
  daily_update_reminder: {
    subject: "Updates and summaries",
    label: "Daily update reminder",
    meaning:
      "When people who have not sent their update of the day yet are reminded. There is one update a day.",
    affects:
      "The reminder of the same day. It goes out at a quarter of an hour, at least 15 minutes before the cut-off.",
  },
  daily_update_cutoff: {
    subject: "Updates and summaries",
    label: "Daily update cut-off",
    meaning: "Until when a daily update counts as on time.",
    affects:
      "Whether an update is late, and when the alert “Daily update missing” starts. It is owed from the first working day after somebody was added, also before they signed in. Updates that were already sent keep their mark. Updates that were already sent keep their mark.",
  },
  panel_opened_on: {
    subject: "Updates and summaries",
    label: "Day the panel was opened",
    meaning:
      "The first day for which daily updates and weekly summaries are owed. The panel writes it down by itself when the first Employee signs in, and never moves it afterwards. Empty: not open yet.",
    affects:
      "What counts as missing: the alerts, the boards, Home and the KPIs. You can enter go-live day beforehand; then it does not matter who signs in earlier.",
  },
  weekly_summary_due: {
    subject: "Updates and summaries",
    label: "Weekly summary due",
    meaning:
      "The day and time by which Team Leads send the weekly summary. On a Sunday, 11:30 pm at the latest.",
    affects:
      "Whether a summary is late, and when the alert “Weekly summary missing” starts.",
  },
  client_daily_report_time: {
    subject: "Clients and delivery",
    label: "Daily client report time",
    meaning:
      "When the daily report for clients goes out, with the results of the day before.",
    affects:
      "The due time of the next daily reports, and the alert “Client report not sent”.",
  },
  client_issue_sla_hours: {
    subject: "Clients and delivery",
    label: "Reply time for client issues",
    meaning:
      "How long the owner has to answer a client issue, by how serious it is.",
    affects:
      "The due time of new and reopened issues, and the alert “Client issue past SLA”.",
  },
  defect_sla_hours: {
    subject: "Clients and delivery",
    label: "Time to fix a defect",
    meaning:
      "How long AI and Tech have to fix a defect, by how serious it is. A working day is 10 hours.",
    affects: "The due time of new defects.",
  },
  project_steps: {
    subject: "Clients and delivery",
    label: "Steps of a new project",
    meaning:
      "The steps a new project can start with, in this order. They become its first milestones.",
    affects: "The New project form. Projects that exist keep their milestones.",
  },
  review_sla_working_days: {
    subject: "Clients and delivery",
    label: "Time to review submitted work",
    meaning: "How long a reviewer has after work is submitted.",
    affects:
      "The KPI for review time. The alert “Review waiting” has its own time under Alert rules.",
  },
  creative_replacement_working_days: {
    subject: "Clients and delivery",
    label: "Time to replace a tired ad",
    meaning:
      "How long the team has to pause or replace an ad that people have seen too often, from the day the alert “Creative fatigued” comes.",
    affects:
      "The KPI Creative replacement turnaround, for ads that get tired from now on.",
  },
  lead_routing_sla_working_hours: {
    subject: "Sales",
    label: "Time to give a lead an owner",
    meaning: "How soon a new lead must have an owner.",
    affects:
      "The clock on every lead that has no owner yet, older ones included, and the KPI for lead routing.",
  },
  lead_first_response_sla_working_hours: {
    subject: "Sales",
    label: "Time to the first contact",
    meaning: "How soon a new lead must be contacted.",
    affects:
      "The clock on every lead that was not contacted yet, older ones included, and the KPI for first response.",
  },
  remark_default_reply_by: {
    subject: "Remarks and notifications",
    label: "Reply-by time of a remark",
    meaning:
      "How long the owner has to answer when the writer picks no time, by the kind of remark.",
    affects:
      "New remarks, the alert “Remark not answered” and the KPI for escalations.",
  },
  remark_auto_resolve_working_days: {
    subject: "Remarks and notifications",
    label: "Closing a remark marked as done",
    meaning:
      "After how many working days without an answer a remark marked as done closes by itself.",
    affects:
      "Remarks that are marked as done and wait for an answer, from the next hour on.",
  },
  page_owners: {
    subject: "Remarks and notifications",
    label: "Who gets a remark on a page",
    meaning:
      "Who a remark on a whole page goes to when the writer picks nobody.",
    affects: "New remarks on pages. Remarks on a record go to its owner.",
  },
  notification_email_delay_min: {
    subject: "Remarks and notifications",
    label: "Wait before an email",
    meaning:
      "How long a notification stays unread before it is sent by email as well.",
    affects: "Everyone who has not chosen their own time in their settings.",
  },
  digest_time: {
    subject: "Remarks and notifications",
    label: "Morning digest",
    meaning: "When the daily email with open items goes out.",
    affects: "Everyone who has not chosen their own time in their settings.",
  },
  quiet_hours: {
    subject: "Remarks and notifications",
    label: "Quiet hours",
    meaning:
      "When no push or email is sent. The same start and end means no quiet hours.",
    affects:
      "Everyone who has not chosen their own hours. Critical alerts still come through.",
  },
  joiner_tools: {
    subject: "People",
    label: "Tools for new joiners",
    meaning:
      "The tools HR can ask for in the New joiner panel, and who sets each one up. Never write a password here.",
    affects:
      "The New joiner panel, and the checklist of people added from now on.",
  },
  people_requests_in_panel: {
    subject: "People",
    label: "Requests made in the panel",
    meaning:
      "Whether people ask for leave and HR help here. Turn one off when another system takes it over.",
    affects: "The leave and HR request pages. Older requests stay readable.",
  },
  hr_request_sla_working_hours: {
    subject: "People",
    label: "Reply time for HR requests",
    meaning: "How long HR has to answer a request.",
    affects: "The due time of new HR requests.",
  },
  leave_request_sla_working_hours: {
    subject: "People",
    label: "Time to decide a leave request",
    meaning: "How long the manager or HR has to decide.",
    affects: "The KPI for leave requests.",
  },
  billing_rules: {
    subject: "Money",
    label: "Smallest deal amounts",
    meaning:
      "The smallest monthly fee for a service, and the smallest amount for a single piece of work.",
    affects:
      "The note “below the billing minimum” on deals and contracts. It informs and blocks nothing.",
  },
  internal_brands_in_revenue: {
    subject: "Money",
    label: "Own brands in revenue",
    meaning: "Whether the company's own brands count in revenue.",
    affects: "",
    fixed:
      "They never count in revenue, whatever is stored here. It cannot be changed on this page.",
  },
  meta_attribution: {
    subject: "Advertising",
    label: "Meta attribution",
    meaning:
      "How many days after a click or a view of an ad a purchase still counts for it.",
    affects: "",
    fixed:
      "Every account is read with 7 days after a click and 1 day after a view, whatever is stored here. It cannot be changed on this page.",
  },
  sheet_sync_minutes: {
    subject: "Google Sheets",
    label: "How often Google Sheets are read",
    meaning: "The time between two reads of people's Google Sheets.",
    affects:
      "Nothing today: daily work is entered in the panel, and nobody gets a sheet.",
  },
  people_sheets_folder: {
    subject: "Google Sheets",
    label: "Folder for Google Sheets",
    meaning: "Where new Google Sheets would be made.",
    affects:
      "Nothing today: daily work is entered in the panel, and nobody gets a sheet.",
  },
};

/** Keys whose change moves so much that it is asked once more, with what it does. */
export const ASK_FIRST: Readonly<Record<string, string>> = {
  panel_opened_on:
    "This changes for which days everybody owes a daily update. An earlier day makes more of them missing, a later day takes the missing ones before it away, and an empty one means that nobody owes any until the next Employee signs in for the first time. Change the day?",
  timezone:
    "This moves every cut-off, due time, reminder and working hour in the company at once, and the day a KPI counts for. The panel goes on showing India time. Change the time zone?",
};

const PARTS: Readonly<Record<string, string>> = {
  weekday: "Day",
  min_monthly_per_category_paise: "A month, for each service (₹)",
  min_per_deed_paise: "For a single piece of work (₹)",
  click_days: "After a click",
  view_days: "After a view",
  hr_requests: "HR requests",
  leave: "Leave requests",
  label: "Name",
  owner: "Set up by",
  ads: "Ads",
  content: "Content calendar",
  seo: "SEO",
  creators: "Influencers",
  studio: "Kiganto Studio",
  ai: "Kiganto AI",
  tech: "Kiganto Tech",
  sales: "Sales pipeline",
  reviews: "Overview of the Founder and the Business Head",
  decisions: "Reviews and decisions",
  depts: "Departments",
};

/** The name of one part of a value, e.g. "Start" of the office hours. */
export function partLabel(name: string): string {
  return PARTS[name] ?? humanizeEnumValue(name);
}

export function keyWords(row: {
  key: string;
  description: string | null;
}): KeyWords {
  return (
    KEYS[row.key] ?? {
      subject: "Other",
      label: humanizeEnumValue(row.key),
      meaning: row.description ?? "No description yet.",
      affects: "",
    }
  );
}

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

const CHOICES: Readonly<Record<string, string>> = {
  next_working_day_end: "End of the next working day",
  department_lead: "The department's lead",
  bh: "Business Head",
  ops: "Operations Head",
  founder: "Founder",
  sales_head: "Head of Sales",
  hr: "HR",
  talent: "Talent",
  portal_admin: "Portal Admin",
  manager: "The person's manager",
  team_lead: "Team Lead",
};

export function choiceLabel(option: string | number): string {
  if (typeof option === "number")
    return option === 0
      ? "Not counted"
      : `${option} ${option === 1 ? "day" : "days"}`;
  const n = /^(\d+)_working_(hour|day)s$/.exec(option);
  if (n) return `${n[1]} working ${n[2]}${n[1] === "1" ? "" : "s"}`;
  return CHOICES[option] ?? humanizeEnumValue(option);
}

/** "19:00" as the panel writes a time. */
export function clockText(value: string): string {
  const [hour, minute] = value.split(":").map(Number);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

const inRupees = (paise: number) => formatRupees(paise);

/** What the limits of one field are; empty when it has none worth saying. */
export function limitText(rule: Rule): string {
  switch (rule.type) {
    case "number":
      return rule.min === undefined || rule.max === undefined
        ? ""
        : `${rule.min} to ${rule.max.toLocaleString("en-IN")}${rule.unit ? ` ${rule.unit}` : ""}`;
    case "money":
      return rule.min === undefined || rule.max === undefined
        ? "In rupees"
        : `${inRupees(rule.min)} to ${inRupees(rule.max)}`;
    case "text":
      return `At most ${rule.max.toLocaleString("en-IN")} characters`;
    case "code":
      return "2 to 40 small letters, digits and underscores";
    case "date":
      return "Empty while there is no day";
    case "timezone":
      return "The time zone of a place, such as Asia/Kolkata";
    case "list":
      return `At most ${rule.max} entries`;
    default:
      return "";
  }
}

/** A value in words. Something of another shape than its rule is shown as it is stored. */
export function valueText(rule: Rule, value: Json | undefined): string {
  if (value === undefined || value === null) return "Not set";
  if (!fits(rule, value)) return JSON.stringify(value);
  switch (rule.type) {
    case "time":
      return CLOCK.test(value as string)
        ? clockText(value as string)
        : (value as string);
    case "date":
      return value === ""
        ? "Not set"
        : DAY.test(value as string)
          ? formatDate(value as string)
          : (value as string);
    case "yes_no":
      return value ? "Yes" : "No";
    case "weekday":
      return WEEKDAYS[(value as number) - 1] ?? String(value);
    case "money":
      return Number.isSafeInteger(value)
        ? inRupees(value as number)
        : String(value);
    case "number":
      return `${(value as number).toLocaleString("en-IN")}${rule.unit ? ` ${value === 1 ? rule.unit.replace(/s$/, "") : rule.unit}` : ""}`;
    case "choice":
      return choiceLabel(value as string | number);
    case "group":
      return rule.fields
        .map(
          (field) =>
            `${partLabel(field.name)}: ${valueText(field.rule, (value as Record<string, Json>)[field.name])}`,
        )
        .join("; ");
    case "list": {
      const entries = (value as Json[]).map((entry) =>
        rule.item.type === "group" &&
        entry !== null &&
        typeof entry === "object" &&
        !Array.isArray(entry) &&
        typeof entry.label === "string"
          ? `${entry.label}${typeof entry.owner === "string" ? ` (${choiceLabel(entry.owner)})` : ""}`
          : valueText(rule.item, entry),
      );
      return entries.length === 0 ? "No entries" : entries.join(", ");
    }
    case "json":
      return JSON.stringify(value);
    default:
      // A choice whose rule is not at hand (the audit log) is still a choice.
      return rule.type === "text" &&
        (Object.hasOwn(CHOICES, value as string) ||
          /^[a-z0-9]+(_[a-z0-9]+)+$/.test(value as string))
        ? choiceLabel(value as string)
        : String(value);
  }
}

// ------------------------------------------------- from fields to a value

/**
 * What the fields hold while someone types: numbers and amounts as text, all
 * else as stored.
 */
export type Draft =
  string | boolean | number | Draft[] | { [key: string]: Draft };

export function toDraft(rule: Rule, value: Json | undefined): Draft {
  switch (rule.type) {
    case "yes_no":
      return value === true;
    case "money":
      return Number.isSafeInteger(value) ? toRupeesString(value as number) : "";
    case "group": {
      const parts = (value ?? {}) as Record<string, Json>;
      return Object.fromEntries(
        rule.fields.map(({ name, rule }) => [name, toDraft(rule, parts[name])]),
      );
    }
    case "list":
      return ((value ?? []) as Json[]).map((entry) =>
        toDraft(rule.item, entry),
      );
    case "json":
      return JSON.stringify(value ?? null, null, 2);
    case "choice":
      return (value as string | number | undefined) ?? rule.options[0];
    default:
      return value === undefined || value === null ? "" : String(value);
  }
}

export type Read = { value: Json } | { problem: string };

/**
 * The value the fields stand for, or what cannot be read as one. Whether a
 * readable value is allowed is the database's answer.
 */
export function fromDraft(rule: Rule, draft: Draft, what = "The value"): Read {
  switch (rule.type) {
    case "number":
    case "weekday": {
      const text = String(draft).trim();
      if (text === "") return { problem: `${what} is missing.` };
      return /^-?\d{1,15}(\.\d+)?$/.test(text)
        ? { value: Number(text) }
        : { problem: `${what} must be a number.` };
    }
    case "money": {
      if (String(draft).trim() === "")
        return { problem: `${what} is missing.` };
      const paise = parseRupees(String(draft));
      return paise === null
        ? { problem: `${what} must be an amount in rupees, such as 35,000.` }
        : { value: paise };
    }
    case "group": {
      const parts = draft as Record<string, Draft>;
      const value: Record<string, Json> = {};
      for (const field of rule.fields) {
        const read = fromDraft(
          field.rule,
          parts[field.name],
          partLabel(field.name),
        );
        if ("problem" in read) return read;
        value[field.name] = read.value;
      }
      return { value };
    }
    case "list": {
      const value: Json[] = [];
      for (const [index, entry] of (draft as Draft[]).entries()) {
        const read = fromDraft(rule.item, entry);
        if ("problem" in read)
          return { problem: `Entry ${index + 1}: ${read.problem}` };
        value.push(read.value);
      }
      return { value };
    }
    case "json":
      try {
        return { value: JSON.parse(String(draft)) as Json };
      } catch {
        return { problem: `${what} is not valid JSON.` };
      }
    case "text":
    case "timezone":
    case "code":
      return { value: String(draft).trim() };
    default:
      return { value: draft as Json };
  }
}
