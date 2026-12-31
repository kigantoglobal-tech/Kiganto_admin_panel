import { z } from "zod";
import { ENUM_VALUES, type EnumValue, humanizeEnumValue } from "@/lib/enums";
import { clockText } from "../../settings/_lib/settings";

/**
 * /admin/alert-rules (P4-T11, docs/03 §5, docs/04 §3): the words for the rules
 * and their escalation. The rules, their limits and who may change what come
 * from alert_rules_overview() and alert_rules_state(); the database checks
 * every change (alerts.check_rule_values, guard_alert_rules).
 */

export type Severity = EnumValue<"severity">;
export const SEVERITIES = ENUM_VALUES.severity;

// ------------------------------------------------------------------ shapes

const amount = z.union([
  z.number(),
  /** A step of the standard escalation that follows a threshold. */
  z.object({ param: z.string(), times: z.number().optional() }),
]);
export const stepSchema = z.object({
  level: z.number(),
  to: z.array(z.string()),
  after_hours: amount.optional(),
  after_working_days: amount.optional(),
  next_working_day_at: z.string().optional(),
  owner_role: z.string().optional(),
});
export type Step = z.infer<typeof stepSchema>;

const paramsSchema = z.record(z.string(), z.union([z.number(), z.string()]));
export type Params = z.infer<typeof paramsSchema>;

export const overviewSchema = z.object({
  code: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  severity: z.enum(ENUM_VALUES.severity),
  params: paramsSchema,
  param_defaults: paramsSchema,
  /** The company's own ladder; null while the standard one counts. */
  escalation: z.array(stepSchema).nullable(),
  escalation_in_force: z.array(stepSchema),
  manual_resolve: z.boolean(),
  schedule: z.string(),
  runs: z.boolean(),
  run_bucket: z.string().nullable(),
  can_edit: z.boolean(),
  editable_columns: z.array(z.string()),
});

const limitSchema = z.object({
  min: z.number(),
  max: z.number(),
  unit: z.string(),
});
export type Limit = z.infer<typeof limitSchema>;

export const stateSchema = z.object({
  code: z.string(),
  first_also: z.array(z.string()),
  standard_ladder: z.array(stepSchema),
  limits: z.record(z.string(), limitSchema),
  open_count: z.number().nullable(),
  changed_at: z.string().nullable(),
  changed_by: z.string().nullable(),
});

export type AlertRule = z.infer<typeof overviewSchema> &
  z.infer<typeof stateSchema>;

const savedSchema = overviewSchema.pick({
  enabled: true,
  severity: true,
  params: true,
  escalation: true,
  manual_resolve: true,
});
/**
 * A row of alert_rules as text, to be compared with the page's. It goes
 * through the same schema: Postgres orders the parts of a step in its own way,
 * and the same steps in another order would look like someone else's change.
 */
export function savedText(row: unknown): string | null {
  const parsed = savedSchema.safeParse(row);
  return parsed.success ? valuesText(parsed.data) : null;
}
export function valuesText(values: RuleValues): string {
  const { enabled, severity, params, escalation, manual_resolve } = values;
  return JSON.stringify({
    enabled,
    severity,
    params,
    escalation,
    manual_resolve,
  });
}

/** What the form edits, and what "changed meanwhile" compares. */
export interface RuleValues {
  enabled: boolean;
  severity: Severity;
  params: Params;
  escalation: Step[] | null;
  manual_resolve: boolean;
}

export function ruleValues(rule: AlertRule): RuleValues {
  return {
    enabled: rule.enabled,
    severity: rule.severity,
    params: rule.params,
    escalation: rule.escalation,
    manual_resolve: rule.manual_resolve,
  };
}

// ------------------------------------------------------------------- words

interface RuleWords {
  area: string;
  /** What the rule looks for, without its thresholds: those are shown beside it. */
  watches: string;
  /** Who the alert belongs to, at the start of a sentence. */
  owner: string;
  /**
   * Who the rule tells besides the owner and the steps, in its own function or
   * trigger: "the Head of Sales after 1 working day, for a client call".
   * rules.test.ts fails for a running rule that tells more people without it.
   */
  also?: string | ((ladder: readonly Step[]) => string | null);
  /** Its times or numbers are kept in /admin/settings under these keys. */
  settings?: string[];
  /** Where the rule changes something by itself. */
  note?: string;
}

/**
 * A rule that is not here shows under Other, with the name the database has.
 * One that runs must be here: rules.test.ts reads the running ones.
 */
export const RULES: Readonly<Record<string, RuleWords>> = {
  task_overdue: {
    area: "Work",
    watches: "A task is past its due date and not finished.",
    owner: "The person the task is assigned to",
    note: "It becomes high by itself when the Team Lead's time has passed.",
  },
  task_blocked: {
    area: "Work",
    watches: "A task has been blocked for too long.",
    owner: "The person the task is assigned to",
  },
  task_review_waiting: {
    area: "Work",
    watches: "Submitted work has not been reviewed in time.",
    owner: "The reviewer",
  },
  daily_update_missing: {
    area: "Work",
    watches:
      "Someone who must send a daily update has not sent it by the cut-off.",
    owner: "The person",
    settings: ["daily_update_reminder", "daily_update_cutoff"],
  },
  weekly_summary_missing: {
    area: "Work",
    watches: "A Team Lead has not sent the weekly summary in time.",
    owner: "The Team Lead",
    settings: ["weekly_summary_due"],
  },
  blocker_unowned: {
    area: "Work",
    watches: "An open blocker has no owner, no next action or no review date.",
    owner: "The Team Lead",
  },
  handoff_not_accepted: {
    area: "Work",
    watches: "A handoff has not been accepted, or is past its due date.",
    owner:
      "The receiving Team Lead; for Sales and Sales Operations the Head of Sales",
  },
  meeting_conflict: {
    area: "Work",
    watches: "Someone is needed in two meetings at the same time.",
    owner: "The person and both organisers",
    also: "the Head of Sales after 1 working day, for a client call",
  },
  remark_overdue: {
    area: "Remarks and requests",
    watches: "A remark is past its reply-by time and not answered.",
    owner: "The person the remark is for",
    settings: ["remark_default_reply_by"],
    note: "Remarks of the kind escalation are always high.",
  },
  access_request_pending: {
    area: "Remarks and requests",
    watches: "A request for access has not been decided.",
    owner:
      "The Team Lead, or who covers for them; while nobody does, the Business Head, and HR is told too",
  },
  decision_overdue: {
    area: "Management",
    watches: "An open decision is past the date it was needed.",
    owner: "The person who decides",
  },
  call_unclaimed: {
    area: "Sales",
    watches: "A sales call is coming up and nobody has taken it.",
    owner: "The Head of Sales",
  },
  call_notes_missing: {
    area: "Sales",
    watches:
      "A call was held and its notes are not complete by the end of the day.",
    owner: "The owner of the call",
  },
  deal_stuck: {
    area: "Sales",
    watches: "A deal has been in the same stage for too long.",
    owner: "The owner of the deal, or its Account Manager",
  },
  growth_plan_missing: {
    area: "Sales",
    watches:
      "A deal is in the growth plan stage and no growth plan is recorded.",
    owner: "The Account Manager",
  },
  proposal_followup_due: {
    area: "Sales",
    watches: "A proposal was sent, and nobody followed up by the agreed date.",
    owner: "The owner of the proposal",
  },
  proposal_approval_waiting: {
    area: "Sales",
    watches:
      "An AI or Tech project is waiting for approval inside the company.",
    owner: "The approver",
  },
  sow_approval_waiting: {
    area: "Sales",
    watches: "A SOW was sent for approval and is not approved yet.",
    owner: "The Business Head",
  },
  sow_not_signed: {
    area: "Sales",
    watches:
      "The payment has arrived, and the SOW is not written or not signed.",
    owner: "The Account Manager",
    note: "It becomes high by itself after the same time again.",
  },
  onboarding_incomplete: {
    area: "Sales",
    watches:
      "An onboarding is taking too long, or the kickoff is near and items are open.",
    owner: "The Account Manager",
    // Their own alert, on the brand, when the first step of the ladder is due.
    also: (ladder) => {
      const first = [...ladder].sort((a, b) => a.level - b.level)[0];
      return first ? `the Team Leads who deliver it ${stepTime(first)}` : null;
    },
  },
  invoice_not_sent: {
    area: "Billing",
    watches: "This month's invoice of an active client has not been sent.",
    owner: "The Account Manager",
  },
  invoice_unpaid: {
    area: "Billing",
    watches: "A sent invoice is past its due date and not paid.",
    owner: "The Account Manager",
  },
  renewal_due: {
    area: "Billing",
    watches:
      "A contract ends soon, and there was no account review in the last 60 days.",
    owner: "The Account Manager",
  },
  client_issue_raised: {
    area: "Clients",
    watches: "A client issue was written down and nobody has answered it yet.",
    owner: "The owner of the issue",
  },
  client_issue_sla: {
    area: "Clients",
    watches: "A client issue was not answered in time.",
    owner: "The owner of the issue",
    settings: ["client_issue_sla_hours"],
  },
  brand_health_red: {
    area: "Clients",
    watches: "The health of a brand is red, or has been amber for 14 days.",
    owner: "The Account Manager",
  },
  ad_spend_cap: {
    area: "Advertising",
    watches: "Today's ad spend is close to the daily cap, or over it.",
    owner: "The person who runs the ads",
    also: "the Digital Marketing Head as soon as the high alert starts",
    note: "It is high as soon as the spend reaches the second percentage.",
  },
  roas_below_floor: {
    area: "Advertising",
    watches:
      "Yesterday's ROAS of a sales campaign account was under its floor.",
    owner: "The person who runs the ads",
    also: "the Digital Marketing Head on the second bad day in a row",
  },
  budget_pacing_off: {
    area: "Advertising",
    watches: "The spend of the month is too far behind or ahead of the plan.",
    owner: "The person who runs the ads",
  },
  ad_account_disconnected: {
    area: "Advertising",
    watches: "An ad account can no longer be read.",
    owner: "The person who runs the ads, and the Portal Admin",
  },
  tracking_check_due: {
    area: "Advertising",
    watches:
      "An account with a running priority campaign had no tracking check for too long.",
    owner: "The person who runs the ads",
  },
  creative_fatigue: {
    area: "Advertising",
    watches: "People see an ad too often, and fewer of them click.",
    owner: "The person who runs the ads",
  },
  integration_stale: {
    area: "Platform",
    watches:
      "A connected source has not been read for too long, or emails do not go out or do not arrive.",
    owner: "The Portal Admin",
    also: "the Digital Marketing Head after 1 working day, for ads data",
  },
  posts_behind_plan: {
    area: "Social media and Studio",
    watches: "Fewer posts are published than planned up to today.",
    owner: "The person who looks after the account",
  },
  qc_skipped: {
    area: "Social media and Studio",
    watches: "A post was scheduled or published without a quality check.",
    owner: "The Team Lead of Social media",
  },
  studio_item_late: {
    area: "Social media and Studio",
    watches: "A Studio item is past its due date and not delivered.",
    owner: "The owner in Studio",
  },
  client_report_not_sent: {
    area: "Clients",
    watches: "A report for a client was not sent in time.",
    owner: "The Account Manager",
    settings: ["client_daily_report_time"],
  },
  deliverables_behind: {
    area: "Clients",
    watches:
      "After the 15th, less is delivered than the SOW plans up to that day.",
    owner: "The Team Lead who delivers it",
  },
  joining_documents_due: {
    area: "People",
    watches:
      "The documents of a new joiner are not complete 48 hours after joining.",
    owner: "HR",
  },
  joiner_not_signed_in: {
    area: "People",
    watches: "A new joiner has not signed in after joining.",
    owner: "HR",
  },
  setup_incomplete: {
    area: "People",
    watches: "Someone has not finished the steps to get started.",
    owner: "The person",
  },
  setup_request_pending: {
    area: "People",
    watches: "An approval for a new joiner is waiting.",
    owner: "The approver",
  },
  joiner_setup_stale: {
    area: "People",
    watches:
      "A joiner sheet is still a draft, or waits for approval, shortly before the joining date.",
    owner: "HR, or the approver when it waits for one,",
  },
  work_sheet_not_made: {
    area: "Google Sheets",
    watches: "Someone was asked to make their Google Sheet and has not.",
    owner: "The person",
  },
  work_sheet_sync_failed: {
    area: "Google Sheets",
    watches:
      "A connected Google Sheet could not be read several times in a row, or one of its tabs stopped.",
    owner: "The Portal Admin",
  },
  work_sheet_rows_invalid: {
    area: "Google Sheets",
    watches:
      "Rows of a connected Google Sheet wait or are refused for more than 15 minutes.",
    owner: "The person the sheet acts for",
  },
  capacity_overload: {
    area: "People",
    watches:
      "Someone has had more work than they have time for, for two weeks.",
    owner: "The Team Lead",
  },
};

export function ruleWords(rule: { code: string; name: string }): RuleWords {
  return (
    RULES[rule.code] ?? {
      area: "Other",
      watches: rule.name,
      owner: "The owner of the record",
    }
  );
}

export const AREAS: readonly string[] = [
  ...new Set(Object.values(RULES).map((rule) => rule.area)),
  "Other",
];

/** What a threshold means. One that is not here is called by its key. */
export const PARAMS: Readonly<Record<string, string>> = {
  "task_overdue.tl_after_days": "Days until the Team Lead is told",
  "task_overdue.top_after_days":
    "Days until the Business Head and the Founder are told",
  "task_blocked.days": "Days blocked before the alert",
  "task_review_waiting.working_days": "Working days a reviewer has",
  "blocker_unowned.hours": "Hours without an owner, action or date",
  "handoff_not_accepted.working_days": "Working days to accept a handoff",
  "remark_overdue.manager_after_hours": "Hours until the manager is told",
  "call_unclaimed.hours": "Hours before the call",
  "deal_stuck.days": "Days in the same stage",
  "growth_plan_missing.days": "Days without a growth plan",
  "proposal_followup_due.head_after_days":
    "Days until the Head of Sales is told",
  "proposal_approval_waiting.days": "Days waiting for approval",
  "sow_approval_waiting.days": "Days waiting for approval",
  "sow_not_signed.days": "Days after the payment",
  "onboarding_incomplete.days": "Days an onboarding may take",
  "invoice_not_sent.day": "Day of the month by which it is sent",
  "renewal_due.days": "Days before the contract ends",
  "ad_spend_cap.warn_pct": "Percent of the daily cap for the warning",
  "ad_spend_cap.over_pct": "Percent of the daily cap for the high alert",
  "tracking_check_due.days": "Days without a tracking check",
  "roas_below_floor.min_spend_rupees": "Smallest spend of the day, in rupees",
  "budget_pacing_off.low_pct": "Lowest percent of the plan",
  "budget_pacing_off.high_pct": "Highest percent of the plan",
  "posts_behind_plan.gap": "Posts behind the plan",
  "deliverables_behind.pct": "Percent behind the plan",
  "access_request_pending.hours": "Hours a request may wait",
  "joiner_not_signed_in.working_days": "Working days after joining",
  "setup_incomplete.working_days": "Working days to finish the steps",
  "setup_request_pending.working_days": "Working days an approval may wait",
  "joiner_setup_stale.working_days": "Working days before the joining date",
  "work_sheet_not_made.working_days": "Working days after the first sign-in",
  "work_sheet_sync_failed.runs": "Failed reads in a row",
  "work_sheet_rows_invalid.working_days":
    "Working days until the manager is told",
  "capacity_overload.pct": "Percent of the person's capacity",
};

export function paramLabel(code: string, key: string): string {
  return PARAMS[`${code}.${key}`] ?? humanizeEnumValue(key);
}

/** Pairs where the first must stay below the second (alerts.params_problem). */
const PAIRS = [
  ["tl_after_days", "top_after_days"],
  ["warn_pct", "over_pct"],
  ["low_pct", "high_pct"],
] as const;

export function limitText(limit: Limit): string {
  return `${limit.min} to ${limit.max.toLocaleString("en-IN")}${limit.unit ? ` ${limit.unit}` : ""}`;
}

// -------------------------------------------------------------- escalation

/** Who a step may name. rules.test.ts holds the list equal to alerts.targets_known(). */
export const TARGETS: Readonly<Record<string, string>> = {
  manager: "the owner's manager",
  team_lead: "the Team Lead",
  unit_head: "the head of the unit",
  account_manager: "the Account Manager",
  delivery_head: "the head of delivery",
  operations_head: "the Operations Head",
  digital_marketing_head: "the Digital Marketing Head",
  sales_head: "the Head of Sales",
  hr: "HR",
  business_head: "the Business Head",
  founder: "the Founder",
};

export function targetLabel(target: string): string {
  return TARGETS[target] ?? humanizeEnumValue(target);
}

/** Whose alert a step is for; "the Team Lead" there, "an employee" here. */
const ownerLabel = (role: string) =>
  role === "employee" ? "an employee" : targetLabel(role);

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const count = (n: number, one: string) =>
  `${n.toLocaleString("en-IN")} ${n === 1 ? one : `${one}s`}`;

/** "the Team Lead and HR". */
export function listText(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? "nobody")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A step of the standard ladder with the thresholds as they are being typed. */
function resolve(
  value: Step["after_hours"],
  params: Readonly<Record<string, number | string>>,
): number | null {
  if (value === undefined) return null;
  if (typeof value === "number") return value;
  const base = Number(params[value.param]);
  return Number.isFinite(base) && base > 0 ? base * (value.times ?? 1) : null;
}

export function resolveLadder(ladder: readonly Step[], params: Params): Step[] {
  return ladder.map((step) => ({
    ...step,
    ...(step.after_hours === undefined
      ? {}
      : { after_hours: resolve(step.after_hours, params) ?? 0 }),
    ...(step.after_working_days === undefined
      ? {}
      : { after_working_days: resolve(step.after_working_days, params) ?? 0 }),
  }));
}

/** When a step comes, after the alert was raised. */
export function stepTime(step: Step): string {
  if (step.next_working_day_at)
    return `on the next working day at ${clockText(step.next_working_day_at)}`;
  if (typeof step.after_hours === "number" && step.after_hours > 0)
    return `after ${step.after_hours % 24 === 0 ? count(step.after_hours / 24, "day") : count(step.after_hours, "hour")}`;
  if (
    typeof step.after_working_days === "number" &&
    step.after_working_days > 0
  )
    return step.after_working_days === 0.5
      ? "after half a working day"
      : `after ${count(step.after_working_days, "working day")}`;
  return "at a time that is not set";
}

/**
 * "The person the task is assigned to and the Team Lead are told at once, the
 * Business Head after 3 days."
 */
export function previewSentence(
  rule: { code: string; name: string; first_also: readonly string[] },
  ladder: readonly Step[],
): string {
  const first = [ruleWords(rule).owner, ...rule.first_also.map(targetLabel)];
  const several = first.length > 1 || / and /.test(first[0]);
  // Steps that differ only in whose alert it is are said once.
  const steps: { text: string; roles: string[] }[] = [];
  for (const step of [...ladder].sort((a, b) => a.level - b.level)) {
    const text = `${listText(step.to.map(targetLabel))} ${stepTime(step)}`;
    const same = steps.find((item) => item.text === text && item.roles.length);
    if (same && step.owner_role) same.roles.push(step.owner_role);
    else steps.push({ text, roles: step.owner_role ? [step.owner_role] : [] });
  }
  const words = ruleWords(rule);
  const also =
    typeof words.also === "function" ? words.also(ladder) : words.also;
  const later = [
    ...steps.map(
      ({ text, roles }) =>
        text +
        (roles.length > 0
          ? ` (only when the owner is ${roles.map(ownerLabel).join(" or ")})`
          : ""),
    ),
    ...(also ? [also] : []),
  ];
  return `${upper(listText(first))} ${several ? "are" : "is"} told at once${
    later.length > 0 ? `, ${later.join(", ")}` : ", and nobody else later"
  }.`;
}

/** When the engine looks at the rule. */
export function runText(bucket: string | null): string {
  if (bucket === "15m") return "Every 15 minutes";
  if (bucket === "hourly") return "Every hour";
  if (bucket === "daily") return "Every day at 8:00, 9:00 and 10:00 am";
  return bucket ?? "Not yet";
}

// ------------------------------------------------- the form and its checks

export type Timing =
  "after_hours" | "after_working_days" | "next_working_day_at";
export const TIMINGS: readonly { value: Timing; label: string }[] = [
  { value: "after_hours", label: "After a number of hours" },
  { value: "after_working_days", label: "After a number of working days" },
  { value: "next_working_day_at", label: "On the next working day at" },
];
/** Largest value of a timing (alerts.ladder_problem). */
export const TIMING_MAX: Readonly<
  Record<Exclude<Timing, "next_working_day_at">, number>
> = { after_hours: 8760, after_working_days: 365 };

/** One of the three steps while it is typed. The level of a step is its place. */
export interface StepDraft {
  on: boolean;
  to: string[];
  timing: Timing;
  /** Hours, working days, or "09:30". */
  when: string;
  ownerRole?: string;
}

export interface RuleDraft {
  enabled: boolean;
  severity: Severity;
  params: Record<string, string>;
  /** null: the standard escalation. */
  steps: StepDraft[] | null;
  manual_resolve: boolean;
}

export const LEVELS = [1, 2, 3] as const;

export function toStepDrafts(ladder: readonly Step[]): StepDraft[] {
  return LEVELS.map((level) => {
    const step = ladder.find((item) => item.level === level);
    if (!step)
      return { on: false, to: [], timing: "after_working_days", when: "1" };
    const timing: Timing =
      step.next_working_day_at !== undefined
        ? "next_working_day_at"
        : step.after_hours !== undefined
          ? "after_hours"
          : "after_working_days";
    return {
      on: true,
      to: step.to,
      timing,
      when: String(step[timing] ?? ""),
      ownerRole: step.owner_role,
    };
  });
}

export function toRuleDraft(values: RuleValues): RuleDraft {
  return {
    ...values,
    params: Object.fromEntries(
      Object.entries(values.params).map(([key, value]) => [key, String(value)]),
    ),
    steps: values.escalation && toStepDrafts(values.escalation),
  };
}

function readStep(
  draft: StepDraft,
  level: number,
): { step: Step } | { problem: string } {
  const name = `Step ${level}`;
  if (draft.to.length === 0)
    return { problem: `${name}: choose who is told, or take the step away.` };
  const base = {
    level,
    to: draft.to,
    ...(draft.ownerRole ? { owner_role: draft.ownerRole } : {}),
  };
  const when = draft.when.trim();
  if (draft.timing === "next_working_day_at")
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(when)
      ? { step: { ...base, next_working_day_at: when } }
      : { problem: `${name}: enter a time, such as 9:30 am.` };
  const max = TIMING_MAX[draft.timing];
  const value = Number(when);
  if (!/^\d+(\.\d+)?$/.test(when) || value <= 0 || value > max)
    return {
      problem: `${name}: enter a number above 0, up to ${max.toLocaleString("en-IN")} ${draft.timing === "after_hours" ? "hours" : "working days"}.`,
    };
  return { step: { ...base, [draft.timing]: value } };
}

/** The steps that are complete, for the sentence that follows the typing. */
export function draftLadder(steps: readonly StepDraft[]): Step[] {
  return steps.flatMap((step, index) => {
    if (!step.on) return [];
    const read = readStep(step, LEVELS[index]);
    return "step" in read ? [read.step] : [];
  });
}

/** What the draft stands for, or why it cannot be saved. The database checks again. */
export function readDraft(
  rule: Pick<AlertRule, "code" | "limits" | "params">,
  draft: RuleDraft,
): { values: RuleValues } | { problem: string } {
  const params: Params = {};
  for (const [key, text] of Object.entries(draft.params)) {
    const limit = rule.limits[key];
    if (!limit) {
      params[key] = rule.params[key];
      continue;
    }
    const value = Number(text.trim());
    if (!/^\d+$/.test(text.trim()) || value < limit.min || value > limit.max)
      return {
        problem: `${paramLabel(rule.code, key)}: enter a whole number, ${limitText(limit)}.`,
      };
    params[key] = value;
  }
  for (const [low, high] of PAIRS)
    if (low in params && high in params && params[low] >= params[high])
      return {
        problem: `“${paramLabel(rule.code, low)}” must be a smaller number than “${paramLabel(rule.code, high)}”.`,
      };

  let escalation: Step[] | null = null;
  if (draft.steps) {
    escalation = [];
    for (const [index, item] of draft.steps.entries()) {
      if (!item.on) continue;
      const read = readStep(item, LEVELS[index]);
      if ("problem" in read) return read;
      const last = escalation.at(-1);
      for (const timing of ["after_hours", "after_working_days"] as const) {
        const before = last?.[timing];
        const now = read.step[timing];
        if (
          typeof before === "number" &&
          typeof now === "number" &&
          now <= before
        )
          return {
            problem: `Step ${LEVELS[index]} must come later than step ${last?.level}.`,
          };
      }
      escalation.push(read.step);
    }
  }
  return {
    values: {
      enabled: draft.enabled,
      severity: draft.severity,
      params,
      escalation,
      manual_resolve: draft.manual_resolve,
    },
  };
}

/** Switching off a rule of this severity is asked once more. */
export function isSerious(severity: Severity): boolean {
  return severity === "critical" || severity === "high";
}

// ----------------------------------------------------------------- history

/** What one change of a rule changed, in words. */
export function changeText(
  code: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] {
  const same = (key: string) =>
    JSON.stringify(before[key] ?? null) === JSON.stringify(after[key] ?? null);
  const lines: string[] = [];
  if (!same("enabled"))
    lines.push(after.enabled === false ? "Switched off" : "Switched on");
  if (!same("severity"))
    lines.push(
      `Severity: ${humanizeEnumValue(String(before.severity))} → ${humanizeEnumValue(String(after.severity))}`,
    );
  if (!same("params")) {
    const old = (before.params ?? {}) as Record<string, unknown>;
    const now = (after.params ?? {}) as Record<string, unknown>;
    for (const key of new Set([...Object.keys(old), ...Object.keys(now)]))
      if (old[key] !== now[key])
        lines.push(
          `${paramLabel(code, key)}: ${old[key] ?? "not set"} → ${now[key] ?? "not set"}`,
        );
  }
  if (!same("escalation")) {
    const words = (value: unknown) => {
      const ladder = z.array(stepSchema).safeParse(value);
      return !ladder.success
        ? "the standard escalation"
        : ladder.data.length === 0
          ? "no escalation"
          : ladder.data
              .map(
                (step) =>
                  `${listText(step.to.map(targetLabel))} ${stepTime(step)}`,
              )
              .join(", ");
    };
    lines.push(
      `Escalation: ${words(before.escalation)} → ${words(after.escalation)}`,
    );
  }
  if (!same("manual_resolve"))
    lines.push(
      after.manual_resolve === true
        ? "A person must close its alerts"
        : "Its alerts close by themselves",
    );
  if (!same("name") || !same("schedule"))
    lines.push("The name or the schedule changed with a release");
  return lines.length > 0 ? lines : ["Nothing that is shown here"];
}
