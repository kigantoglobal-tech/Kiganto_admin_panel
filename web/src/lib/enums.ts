/**
 * Labels and status colours for every database enum (docs/09 §1 and §5
 * StatusChip: "one component for every enum, with colour and label from one
 * map").
 *
 * The values are never typed by hand: they come from the generated types
 * (src/types/database.ts, `supabase gen types typescript --local`), so a value
 * added in the spec and a migration shows up here at once. The label and tone
 * tables below are typed against the generated enums, so a new value that
 * needs its own wording or colour is a type error until it gets one.
 */
import { Constants, type Database } from "../types/database";

type PublicEnums = Database["public"]["Enums"];

/** The name of a database enum, e.g. "task_status". */
export type EnumName = keyof PublicEnums;
/** A value of that enum, e.g. EnumValue<"task_status"> is "draft" | "assigned" | ... */
export type EnumValue<N extends EnumName> = PublicEnums[N];

/** Every value of every enum, in database order. */
export const ENUM_VALUES: {
  readonly [N in EnumName]: readonly EnumValue<N>[];
} = Constants.public.Enums;

export const ENUM_NAMES = Object.keys(ENUM_VALUES).sort() as EnumName[];

/** The 14 roles (docs/04 §1), in database order. */
export const APP_ROLES = Constants.public.Enums.app_role;
export type AppRole = EnumValue<"app_role">;

export function isEnumValue<N extends EnumName>(
  name: N,
  value: unknown,
): value is EnumValue<N> {
  return (
    typeof value === "string" &&
    (ENUM_VALUES[name] as readonly string[]).includes(value)
  );
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

/** Role names as docs/04 §1 writes them (job titles keep their capitals). */
export const ROLE_LABELS: Readonly<Record<AppRole, string>> = {
  founder: "Founder",
  business_head: "Business Head",
  digital_marketing_head: "Digital Marketing Head",
  operations_head: "Operations Head",
  sales_head: "Head of Sales",
  sales_exec: "Sales executive",
  sales_ops: "Sales Operations",
  account_manager: "Account Manager",
  team_lead: "Team Lead",
  employee: "Employee",
  hr: "HR",
  talent: "Talent",
  finance: "Finance",
  portal_admin: "Portal Admin",
};

/**
 * Words that keep their own spelling inside a label: names of products and
 * abbreviations. Everything else is sentence case (G-14).
 */
const WORDS: Readonly<Record<string, string>> = {
  ai: "AI",
  c1: "C1",
  c2: "C2",
  crm: "CRM",
  facebook: "Facebook",
  ga4: "GA4",
  gmail: "Gmail",
  google: "Google",
  hr: "HR",
  instagram: "Instagram",
  kiganto: "Kiganto",
  l: "L",
  linkedin: "LinkedIn",
  m: "M",
  meta: "Meta",
  ok: "OK",
  resend: "Resend",
  s: "S",
  saas: "SaaS",
  seo: "SEO",
  sow: "SOW",
  uat: "UAT",
  ugc: "UGC",
  upi: "UPI",
  whatsapp: "WhatsApp",
  x: "X",
  xl: "XL",
  xs: "XS",
  youtube: "YouTube",
};

/** Whole labels that the word rule would get wrong. */
const LABEL_OVERRIDES: {
  readonly [N in EnumName]?: Partial<Record<EnumValue<N>, string>>;
} = {
  app_role: ROLE_LABELS,
  // As everywhere else in the panel; "Executor" is a word of the database.
  member_role: { executor: "Employee" },
  thread_status: { done_check: "Done, to check" },
  seo_issue_status: { wont_fix: "Won't fix" },
  studio_stage: { shoot_generate: "Shoot or generate" },
  requisition_status: { draft: "Waiting for approval" },
  project_kind: { ecommerce: "E-commerce" },
  kpi_unit: { pct: "Percent", inr: "Rupees" },
  sheet_column_type: { yes_no: "Yes or no" },
  alert_state: { auto_resolved: "Auto-resolved" },
  employment_type: { full_time: "Full time", part_time: "Part time" },
  link_kind: {
    meta_ads_manager: "Meta Ads Manager",
    meta_business_suite: "Meta Business Suite",
    youtube_studio: "YouTube Studio",
    google_analytics: "Google Analytics",
    search_console: "Search Console",
    google_ads: "Google Ads",
  },
  provider: {
    google_ads: "Google Ads",
    search_console: "Search Console",
    google_calendar: "Google Calendar",
    google_drive: "Google Drive",
    google_sheets: "Google Sheets",
    kiganto_crm: "Kiganto CRM",
  },
};

/** "changes_requested" -> "Changes requested", "ai_agent" -> "AI agent". */
export function humanizeEnumValue(value: string): string {
  const words = value.split("_").filter((word) => word.length > 0);
  if (words.length === 0) return value;
  return words
    .map(
      (word, index) =>
        WORDS[word] ??
        (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word),
    )
    .join(" ");
}

/** The label of an enum value. An unknown value is shown as it is, never hidden. */
export function enumLabel<N extends EnumName>(
  name: N,
  value: EnumValue<N>,
): string {
  const overrides = LABEL_OVERRIDES[name] as
    Partial<Record<string, string>> | undefined;
  return overrides?.[value] ?? humanizeEnumValue(value);
}

export function roleLabel(role: AppRole): string {
  return ROLE_LABELS[role];
}

/**
 * "Team Lead · SEO". The other roles say their department themselves: "HR · HR"
 * and "Finance · Finance" tell nothing.
 */
export function roleWithDepartment(
  role: AppRole,
  department: string | null | undefined,
  missing?: string,
): string {
  const told = role === "team_lead" || role === "employee";
  const second = told ? (department ?? missing) : null;
  return [roleLabel(role), second].filter(Boolean).join(" · ");
}

// ---------------------------------------------------------------------------
// Status colours (docs/09 §1): used only for status, always with a word too
// ---------------------------------------------------------------------------

/**
 * ok = green (on track), attention = amber, critical = red (overdue, breach),
 * info = blue (in progress, unread), neutral = grey (not started, closed off).
 */
export type Tone = "ok" | "attention" | "critical" | "info" | "neutral";
export const TONES: readonly Tone[] = [
  "ok",
  "attention",
  "critical",
  "info",
  "neutral",
];

type ToneMap = { readonly [N in EnumName]?: Record<EnumValue<N>, Tone> };

/**
 * Status-like enums, value by value. Enums not listed here (kinds, platforms,
 * formats, sources) are categories, not statuses, and are always neutral.
 */
export const STATUS_TONES: ToneMap = {
  access_status: {
    pending: "attention",
    approved: "ok",
    declined: "neutral",
    expired: "neutral",
    revoked: "neutral",
    withdrawn: "neutral",
  },
  alert_state: {
    open: "critical",
    acknowledged: "attention",
    snoozed: "neutral",
    resolved: "ok",
    auto_resolved: "ok",
  },
  blocker_status: { open: "critical", resolved: "ok", cancelled: "neutral" },
  brand_status: {
    onboarding: "info",
    active: "ok",
    paused: "attention",
    notice: "attention",
    churned: "neutral",
  },
  call_status: {
    scheduled: "info",
    completed: "ok",
    no_show: "critical",
    cancelled: "neutral",
    rescheduled: "attention",
  },
  candidate_stage: {
    sourced: "neutral",
    screened: "info",
    shortlisted: "info",
    submitted: "info",
    interview: "info",
    offer: "attention",
    accepted: "ok",
    joined: "ok",
    rejected: "neutral",
    withdrawn: "neutral",
  },
  checklist_status: {
    pending: "attention",
    done: "ok",
    not_applicable: "neutral",
  },
  sheet_file_status: {
    looking: "attention",
    connected: "ok",
    failed: "critical",
    off: "neutral",
  },
  sheet_tab_status: {
    found: "neutral",
    checking: "attention",
    ready: "attention",
    first: "attention",
    live: "ok",
    stopped: "critical",
    off: "neutral",
  },
  sheet_row_status: {
    saved: "ok",
    incomplete: "attention",
    waiting: "attention",
    refused: "critical",
    gone: "neutral",
  },
  connection_status: {
    connected: "ok",
    request_sent: "info",
    token_expired: "critical",
    access_removed: "critical",
    payment_issue: "critical",
    disconnected: "neutral",
  },
  content_status: {
    idea: "neutral",
    brief: "neutral",
    in_production: "info",
    internal_review: "info",
    changes_requested: "attention",
    client_review: "info",
    approved: "ok",
    scheduled: "ok",
    published: "ok",
    cancelled: "neutral",
  },
  contract_status: {
    draft: "neutral",
    active: "ok",
    paused: "attention",
    ended: "neutral",
    cancelled: "neutral",
  },
  creator_status: {
    shortlisted: "neutral",
    submitted: "info",
    accepted: "info",
    rejected: "neutral",
    contracted: "info",
    content_due: "attention",
    content_received: "info",
    approved: "ok",
    live: "ok",
    paid: "ok",
    cancelled: "neutral",
  },
  decision_status: {
    open: "attention",
    decided: "ok",
    deferred: "neutral",
    cancelled: "neutral",
  },
  delivery_state: {
    waiting: "info",
    sending: "info",
    sent: "ok",
    skipped: "neutral",
    failed: "critical",
    provider_off: "neutral",
  },
  employment_status: {
    onboarding: "info",
    active: "ok",
    on_leave: "attention",
    notice: "attention",
    exited: "neutral",
  },
  handoff_status: {
    requested: "attention",
    accepted: "info",
    declined: "critical",
    done: "ok",
  },
  health: { green: "ok", amber: "attention", red: "critical" },
  import_status: {
    validating: "info",
    ready: "info",
    applied: "ok",
    failed: "critical",
    cancelled: "neutral",
  },
  invoice_status: {
    draft: "neutral",
    not_sent: "attention",
    sent: "info",
    partially_paid: "attention",
    paid: "ok",
    void: "neutral",
  },
  issue_status: {
    open: "critical",
    responded: "attention",
    resolved: "ok",
    cancelled: "neutral",
  },
  joiner_setup_status: {
    draft: "neutral",
    submitted: "info",
    created: "ok",
    cancelled: "neutral",
  },
  leave_status: {
    pending: "attention",
    approved: "ok",
    declined: "neutral",
    cancelled: "neutral",
  },
  milestone_status: {
    planned: "neutral",
    in_progress: "info",
    submitted: "info",
    accepted: "ok",
    changes_requested: "attention",
    missed: "critical",
    cancelled: "neutral",
  },
  notif_priority: {
    low: "neutral",
    normal: "info",
    high: "attention",
    critical: "critical",
  },
  opp_stage: {
    lead: "neutral",
    contacted: "info",
    c1: "info",
    c2: "info",
    growth_plan: "info",
    proposal: "info",
    negotiation: "info",
    pro_forma: "info",
    payment: "attention",
    sow: "attention",
    onboarding: "info",
    active: "ok",
    review: "info",
    lost: "neutral",
    nurture: "neutral",
  },
  perf_review_status: {
    draft: "neutral",
    submitted: "info",
    acknowledged: "ok",
    cancelled: "neutral",
  },
  priority: {
    low: "neutral",
    normal: "neutral",
    high: "attention",
    urgent: "critical",
  },
  project_status: {
    proposal_drafting: "neutral",
    awaiting_approval: "attention",
    proposal_sent: "info",
    planning: "info",
    build: "info",
    uat: "info",
    live: "ok",
    active: "ok",
    on_hold: "attention",
    done: "ok",
    cancelled: "neutral",
  },
  proposal_status: {
    drafting: "neutral",
    in_review: "info",
    approved: "ok",
    sent: "info",
    revised: "info",
    accepted: "ok",
    rejected: "neutral",
    expired: "neutral",
  },
  qualification: {
    unqualified: "neutral",
    qualified: "ok",
    disqualified: "neutral",
  },
  request_status: {
    open: "attention",
    in_progress: "info",
    resolved: "ok",
    cancelled: "neutral",
  },
  requisition_status: {
    draft: "neutral",
    approved: "info",
    open: "info",
    on_hold: "attention",
    filled: "ok",
    cancelled: "neutral",
  },
  review_decision: {
    approved: "ok",
    changes_requested: "attention",
    rejected: "critical",
  },
  rsvp: {
    needs_action: "attention",
    accepted: "ok",
    declined: "neutral",
    tentative: "info",
  },
  run_status: {
    running: "info",
    ok: "ok",
    partial: "attention",
    failed: "critical",
  },
  seo_issue_status: {
    open: "attention",
    in_progress: "info",
    fixed: "ok",
    wont_fix: "neutral",
  },
  severity: {
    critical: "critical",
    high: "critical",
    medium: "attention",
    low: "info",
  },
  sow_status: {
    draft: "neutral",
    in_review: "attention",
    approved: "info",
    sent: "info",
    signed: "ok",
    superseded: "neutral",
  },
  studio_stage: {
    brief: "neutral",
    scheduled: "info",
    shoot_generate: "info",
    edit: "info",
    internal_review: "info",
    client_review: "info",
    changes: "attention",
    delivered: "ok",
    cancelled: "neutral",
  },
  task_status: {
    draft: "neutral",
    assigned: "info",
    acknowledged: "info",
    in_progress: "info",
    blocked: "critical",
    submitted: "info",
    under_review: "info",
    changes_requested: "attention",
    approved: "ok",
    closed: "ok",
    cancelled: "neutral",
  },
  thread_status: {
    open: "info",
    answered: "info",
    done_check: "attention",
    resolved: "ok",
    reopened: "attention",
    cancelled: "neutral",
  },
  work_sheet_status: {
    pending: "neutral",
    created: "ok",
    linked: "ok",
    sync_error: "critical",
    archived: "neutral",
  },
};

/** The status colour of an enum value; categories and unknown values are neutral. */
export function enumTone<N extends EnumName>(
  name: N,
  value: EnumValue<N>,
): Tone {
  const tones = STATUS_TONES[name] as Partial<Record<string, Tone>> | undefined;
  return tones?.[value] ?? "neutral";
}
