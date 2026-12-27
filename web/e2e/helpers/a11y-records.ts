// The records a11y.spec.ts opens (P5-T02). Brands, deals, tasks and people are
// in supabase/seed.sql; the modules it has nothing for get one fictional
// record each here (G-13), on seeded brands and people, and lose it again
// afterwards. src/a11y-routes.test.ts checks the columns against the spec.

const id = (n: string) => `e2e86000-0000-4000-8000-0000000000${n}`;

/** Fits no phone: a page must break it or scroll it in a frame. */
export const LONG = `E2E86${"averylongwordwithoutaspace".repeat(3)}`;

export const ID = {
  adAccount: id("01"),
  ad: id("02"),
  post: id("03"),
  socialAccount: id("04"),
  campaign: id("05"),
  creator: id("06"),
  entry: id("07"),
  site: id("08"),
  keyword: id("09"),
  issue: id("10"),
  contract: id("11"),
  invoice: id("12"),
  blocker: id("13"),
  handoff: id("14"),
  decision: id("15"),
  meeting: id("16"),
  requisition: id("17"),
  candidate: id("18"),
  report: id("19"),
  studioItem: id("20"),
  project: id("21"),
  projectCode: "E2E86-T1",
  defects: id("22"),
  releases: id("23"),
  incidents: id("24"),
  evaluations: id("25"),
  template: id("26"),
  run: id("27"),
} as const;

/** Seeded: brands demo-foods (Harish, Isha, Jai) and mock-motors, task KG-1001, people by number. */
const FOODS = "b0000000-0000-4000-8000-000000000001";
const MOTORS = "b0000000-0000-4000-8000-000000000004";
const TASK = "d0000000-0000-4000-8000-000000000001";
const person = (n: string) => `a0000000-0000-4000-8000-0000000000${n}`;
const [HEAD, OPS, AM, LEAD, WORKER] = ["02", "04", "08", "09", "10"].map(
  person,
);

/** Raw SQL, not text: a sub-select or an expression. */
export class Sql {
  constructor(readonly text: string) {}
}
const sql = (text: string) => new Sql(text);
const dept = (code: string) =>
  sql(`(select id from public.departments where code = '${code}')`);
const TODAY = "(now() at time zone 'Asia/Kolkata')::date";

export type Value = string | number | boolean | null | Sql;

/** One row each: [table, columns]. In order, since later ones point at earlier ones. */
export const RECORDS: readonly (readonly [
  string,
  Readonly<Record<string, Value>>,
])[] = [
  [
    "studio_items",
    {
      id: ID.studioItem,
      brand_id: FOODS,
      type: "video",
      title: `${LONG} reel`,
      owner_id: WORKER,
      due_on: sql(`${TODAY} + 5`),
    },
  ],
  [
    "ad_accounts",
    {
      id: ID.adAccount,
      brand_id: FOODS,
      platform: "meta",
      external_id: "860000000086",
      name: `${LONG} account`,
    },
  ],
  [
    "ad_creatives",
    {
      id: ID.ad,
      ad_account_id: ID.adAccount,
      external_ad_id: "8601",
      name: `${LONG} ad`,
      studio_item_id: ID.studioItem,
    },
  ],
  [
    "social_accounts",
    {
      id: ID.socialAccount,
      brand_id: FOODS,
      platform: "instagram",
      handle: "e2e86_foods",
    },
  ],
  [
    "content_items",
    {
      id: ID.post,
      brand_id: FOODS,
      social_account_id: ID.socialAccount,
      format: "reel",
      title: `${LONG} post`,
      planned_publish_at: sql("now() + interval '3 days'"),
      owner_id: WORKER,
    },
  ],
  [
    "influencer_campaigns",
    { id: ID.campaign, brand_id: FOODS, name: `${LONG} campaign` },
  ],
  [
    "creators",
    {
      id: ID.creator,
      name: `${LONG} creator`,
      handle: "@e2e86_creator",
      platform: "instagram",
      sector_id: sql("(select id from public.sectors order by id limit 1)"),
    },
  ],
  [
    "campaign_creators",
    { id: ID.entry, campaign_id: ID.campaign, creator_id: ID.creator },
  ],
  [
    "seo_sites",
    { id: ID.site, brand_id: MOTORS, domain: "e2e86.mock-motors.test" },
  ],
  [
    "seo_keywords",
    {
      id: ID.keyword,
      site_id: ID.site,
      keyword: `${LONG.toLowerCase()} hatchback`,
    },
  ],
  ["seo_issues", { id: ID.issue, site_id: ID.site, title: `${LONG} issue` }],
  [
    "contracts",
    {
      id: ID.contract,
      brand_id: FOODS,
      pricing_model: "retainer",
      status: "active",
      start_on: sql(`${TODAY} - 60`),
      monthly_fee: 15000000,
    },
  ],
  [
    "invoices",
    {
      id: ID.invoice,
      brand_id: FOODS,
      kind: "tax_invoice",
      number: "E2E86/2026-27/0001",
      issued_on: sql(`${TODAY} - 20`),
      due_on: sql(`${TODAY} - 5`),
      amount: 15000000,
      gst: 2700000,
      total: 17700000,
      status: "sent",
    },
  ],
  [
    "blockers",
    {
      id: ID.blocker,
      task_id: TASK,
      brand_id: FOODS,
      raised_by: WORKER,
      owner_id: LEAD,
      impact: `${LONG} is waiting for photos`,
    },
  ],
  [
    "handoffs",
    {
      id: ID.handoff,
      from_department_id: dept("social_media"),
      to_department_id: dept("studio"),
      task_id: TASK,
      brand_id: FOODS,
      requested_by: LEAD,
      due_on: sql(`${TODAY} + 5`),
    },
  ],
  [
    "decisions",
    {
      id: ID.decision,
      title: `${LONG} decision`,
      owner_id: AM,
      decider_id: HEAD,
      required_by: sql(`${TODAY} + 5`),
      brand_id: FOODS,
    },
  ],
  [
    "meetings",
    {
      id: ID.meeting,
      kind: "internal",
      title: `${LONG} meeting`,
      starts_at: sql("now() + interval '2 days'"),
      ends_at: sql("now() + interval '2 days 30 minutes'"),
      organizer_id: LEAD,
    },
  ],
  [
    "requisitions",
    {
      id: ID.requisition,
      department_id: dept("social_media"),
      role_title: `${LONG} writer`,
      requested_by: LEAD,
      status: "open",
    },
  ],
  [
    "candidates",
    {
      id: ID.candidate,
      requisition_id: ID.requisition,
      name: `${LONG} candidate`,
      email: "e2e86.candidate@example.test",
    },
  ],
  [
    "client_reports",
    {
      id: ID.report,
      brand_id: FOODS,
      // A quarter nobody reports on, so the jobs cannot have opened it already.
      kind: "quarterly",
      period_start: sql(
        `(date_trunc('month', ${TODAY}) - interval '5 months')::date`,
      ),
      period_end: sql(
        `(date_trunc('month', ${TODAY}) - interval '2 months')::date - 1`,
      ),
      due_at: sql("now() + interval '2 days'"),
    },
  ],
  [
    "projects",
    {
      id: ID.project,
      code: ID.projectCode,
      unit_id: sql(
        "(select unit_id from public.departments where code = 'tech')",
      ),
      department_id: dept("tech"),
      name: `${LONG} dashboard`,
      kind: "internal",
      owner_id: OPS,
    },
  ],
  [
    "releases",
    {
      id: ID.releases,
      project_id: ID.project,
      version: "0.86.0",
      released_at: sql("now() - interval '3 days'"),
    },
  ],
  [
    "defects",
    {
      id: ID.defects,
      project_id: ID.project,
      title: `${LONG} defect`,
      severity: "low",
      reported_on: sql(`${TODAY} - 2`),
    },
  ],
  [
    "incidents",
    {
      id: ID.incidents,
      project_id: ID.project,
      severity: "low",
      started_at: sql("now() - interval '2 days'"),
    },
  ],
  [
    "evaluations",
    {
      id: ID.evaluations,
      project_id: ID.project,
      metric: "lighthouse",
      value: 91,
    },
  ],
  [
    "task_templates",
    {
      id: ID.template,
      name: `${LONG} report`,
      department_id: dept("social_media"),
      items: '[{"title": "E2E86 draft the report"}]',
      recurrence: "FREQ=MONTHLY;BYMONTHDAY=25",
      brand_id: FOODS,
      instructions: `${LONG} instructions`,
      due_time: "15:00",
      starts_on: "2027-01-01",
      // Off: the nightly job must file nothing from it.
      active: false,
    },
  ],
  [
    "sync_runs",
    {
      id: ID.run,
      provider: "google_ads",
      job: "e2e86.fixture",
      status: "failed",
      started_at: sql("now() - interval '1 minute'"),
      operations: 12,
      error: "http_403",
    },
  ],
];

const literal = (value: Value) =>
  value instanceof Sql
    ? value.text
    : typeof value === "string"
      ? `'${value.replaceAll("'", "''")}'`
      : String(value);

/** One statement a record, so one that is refused does not take the others with it. */
export const ADD: readonly { table: string; sql: string }[] = RECORDS.map(
  ([table, row]) => ({
    table,
    sql: `insert into public.${table} (${Object.keys(row).join(", ")}) values (${Object.values(
      row,
    )
      .map(literal)
      .join(", ")});`,
  }),
);

/** Rows the database itself writes beside a record, by the column that points at it. */
const BESIDE: readonly (readonly [string, string])[] = [
  ["client_report_deliveries", "report_id"],
  ["candidate_stages", "candidate_id"],
  ["interviews", "candidate_id"],
  ["requisition_events", "requisition_id"],
  ["meeting_participants", "meeting_id"],
  ["project_members", "project_id"],
  ["milestones", "project_id"],
];

/** Takes the records of this file away again, and nothing else. Safe to run twice. */
export const REMOVE_SQL = `
delete from public.notifications where record_id::text like 'e2e86000-%'
  or alert_id in (select id from public.alerts where record_id::text like 'e2e86000-%');
delete from public.alert_events where alert_id in (select id from public.alerts where record_id::text like 'e2e86000-%');
delete from public.alerts where record_id::text like 'e2e86000-%';
${BESIDE.map(([table, column]) => `delete from public.${table} where ${column}::text like 'e2e86000-%';`).join("\n")}
${[...RECORDS]
  .reverse()
  .map(
    ([table]) =>
      `delete from public.${table} where id::text like 'e2e86000-%';`,
  )
  .join("\n")}
`;

export const BESIDE_TABLES = BESIDE;
