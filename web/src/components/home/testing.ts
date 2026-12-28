// Test helper of the homes (imported by *.test.tsx only): a made-up company behind a stand-in for the database client.
// Fictional names and numbers (G-13). Which tiles a role gets is decided in SQL (supabase/tests/kpis/06_home.test.sql).
import type { AppRole } from "@/lib/enums";
import { isTop } from "@/lib/top";
import type {
  BrandCardRow,
  CrossSell,
  DepartmentRow,
  FeeMonth,
  HomeAlerts,
  HomeDecisions,
  HomeMeetings,
  HomeWork,
  TeamRow,
  TileAnswer,
  TileNumbers,
} from "./data";
import { type TileId, wordsOf } from "./tiles";

/** Mon 28 Dec 2026, 11:30 am in India. */
export const NOW = new Date("2026-12-28T06:00:00Z");
export const TODAY = "2026-12-28";

export const num = (
  n: number,
  more: Partial<TileNumbers> = {},
): TileNumbers => ({ n, amount: null, missing: 0, oldest: null, ...more });

const UNITS = [
  ["agency", "Kiganto Agency", 25, 96_000_000, 12, 4],
  ["studio", "Kiganto Studio", 6, 36_500_000, 7, 1],
  ["ai_studio", "Kiganto AI", 5, 22_500_000, 3, 1],
  ["tech", "Kiganto Tech", 5, 21_500_000, 3, 0],
] as const;

/** Numbers of one tile: its known parts as 0, 1, 2 …, so there is always one that is 0. */
function tile(id: TileId): TileAnswer {
  const by = (at: 2 | 3 | 4 | 5): Record<string, TileNumbers> =>
    Object.fromEntries(
      UNITS.map((u) => [
        u[0],
        at === 3 ? num(u[4], { amount: u[3] }) : num(u[at]),
      ]),
    );
  const parts: Record<string, TileNumbers> =
    id === "unit-people"
      ? { ...by(2), other: num(19) }
      : id === "unit-revenue"
        ? by(3)
        : id === "unit-overdue"
          ? { ...by(5), other: num(5) }
          : id === "unit-brands"
            ? { "agency:red": num(3), "agency:green": num(9) }
            : id === "unit-alerts"
              ? { "agency:high": num(2), "studio:low": num(1) }
              : id === "unit-pipeline"
                ? { agency: num(10, { amount: 76_500_000, missing: 1 }) }
                : id.startsWith("dept-")
                  ? { seo: num(2) }
                  : Object.fromEntries(
                      Object.keys(wordsOf(id).keys ?? {}).map((key, i) => [
                        key,
                        num(i),
                      ]),
                    );
  const list = Object.values(parts);
  const n = list.length > 0 ? list.reduce((a, b) => a + b.n, 0) : 3;
  const money = id === "unit-revenue" ? 176_500_000 : null;
  return {
    ...num(n, {
      amount: id === "spend-today" ? 40_400_000 : money,
      missing: id === "spend-today" ? 2 : 0,
    }),
    keys: parts,
  };
}

/** Put together, so internal-links.test.ts does not take a made-up record for a page. */
const pathOf = (page: string, id: string) => `/${page}/${id}`;

const at = (days: number, time = "10:30") =>
  new Date(
    Date.parse(`${TODAY}T${time}:00+05:30`) + days * 86_400_000,
  ).toISOString();

export const ALERTS: HomeAlerts = {
  total: 41,
  keys: { critical: 1, high: 10, medium: 30 },
  rows: (
    [
      ["critical", "Oakline Furniture", "Meta Ads account: payment issue."],
      ["high", "Crest Motors", "Google Ads account: token expired."],
      ["high", "Saffron Kitchen", "ROAS 1.47 is under the floor of 2."],
      ["medium", "Urban Threads", "Over the daily cap: ₹1.09L of ₹1L."],
      ["medium", "Lumen Health", "Landing page proposal waits 6 days."],
    ] as const
  ).map(([severity, title, detail], i) => ({
    id: `a${i}`,
    severity,
    state: i === 1 ? "acknowledged" : "open",
    rule_code: "x",
    title,
    detail,
    path: "/tasks",
    at: at(-2),
    owner_id: null,
    owner: null,
  })),
};

export const WORK = (mode: HomeWork["mode"]): HomeWork => ({
  mode,
  total: 7,
  blocked: 2,
  overdue: 3,
  review: mode === "mine" ? null : 1,
  rows: (
    [
      ["KG-1071", "Collect usage-rights forms from 6 creators", -3, "blocked"],
      ["KG-1091", "Deploy WhatsApp lead-routing agent", -2, "blocked"],
      ["KG-1051", "Verify conversion pixel on checkout", -1, "assigned"],
      ["KG-1060", "Resolve crawl errors on product pages", 0, "submitted"],
      ["KG-1081", "Final retouched assets handover", 4, "in_progress"],
    ] as const
  ).map(([key, title, days, status], i) => ({
    id: `t${i}`,
    key,
    title,
    status,
    priority: "high",
    due_at: at(days, "18:30"),
    overdue: days < 0,
    blocked: status === "blocked",
    review: status === "submitted",
    assignee_id: "p",
    assignee: "Omar H.",
    department: "Influencers",
    brand: i === 2 ? null : "Aurum Jewels",
    brand_slug: i === 2 ? null : "aurum-jewels",
  })),
});

export const MEETINGS: HomeMeetings = {
  total: 2,
  rows: (
    [
      ["Bloom creator shortlist review", 0, "16:00", 4],
      ["Agency stand-up", 1, "09:45", 10],
    ] as const
  ).map(([title, days, time, people], i) => ({
    id: `m${i}`,
    title,
    kind: "internal",
    starts_at: at(days, time),
    ends_at: at(days, time),
    organizer_id: null,
    organizer: null,
    people,
    location: null,
    meet_url: null,
    path: `/calendar/m${i}`,
  })),
};

/** The first waits for the person of meFor(), the second for somebody else. */
export const DECISIONS: HomeDecisions = {
  total: 2,
  late: 0,
  rows: [
    {
      id: "d0",
      title: "Approve Q1 pricing model for AI retainers",
      context: "Fixed monthly retainer or milestone billing.",
      impact: "Proposal slips a week",
      required_by: "2026-12-29",
      late: false,
      owner_id: "p2",
      raised_by: "Aditi C.",
      decider_id: "a0000000-0000-4000-8000-000000000001",
      decider: "Asha Test",
      brand: null,
      brand_slug: null,
      can_decide: true,
      path: pathOf("decisions", "d0"),
    },
    {
      id: "d1",
      title: "Extra creator budget for the Bloom January launch",
      context: null,
      impact: null,
      required_by: TODAY,
      late: false,
      owner_id: "p3",
      raised_by: "Kabir N.",
      decider_id: "p4",
      decider: "Meera R.",
      brand: null,
      brand_slug: null,
      can_decide: true,
      path: pathOf("decisions", "d1"),
    },
  ],
};

export const brand = (more: Partial<BrandCardRow> = {}): BrandCardRow => ({
  id: "b1",
  slug: "bloom-skincare",
  name: "Bloom Skincare",
  kind: "client",
  status: "active",
  health: "amber",
  health_at: null,
  category: "Skincare D2C",
  account_manager_id: "am",
  account_manager: "Ananya G.",
  units: ["agency", "studio"],
  links: [
    { id: "l2", kind: "google_ads", label: null, url: "https://ads.example" },
    {
      id: "l1",
      kind: "meta_ads_manager",
      label: null,
      url: "https://meta.example",
    },
    { id: "l3", kind: "instagram", label: null, url: "https://ig.example" },
  ],
  ads: {
    accounts: 2,
    other_currency: 0,
    spend_today: 7_100_000,
    spend_at: null,
    not_read: 0,
    cap: 9_000_000,
    no_cap: 0,
    sales: [
      {
        platform: "meta",
        accounts: 1,
        counted: 1,
        spend: 1,
        revenue: 1,
        roas: 3.23,
      },
      {
        platform: "google",
        accounts: 1,
        counted: 1,
        spend: 1,
        revenue: 1,
        roas: 2.4,
      },
    ],
    leads: null,
  },
  content: { planned: 24, published: 15 },
  ...more,
});

const PITCH: CrossSell = {
  total: 11,
  rows: [
    {
      brand_id: "b2",
      slug: "urban-threads",
      name: "Urban Threads",
      monthly_fee: 23_000_000,
      fee_missing: false,
      takes: ["agency", "studio"],
      missing: ["ai_studio", "tech"],
      ideas: ["ai_studio:chatbot_or_landing_page", "tech:crm"],
    },
  ],
};

export const FEES: FeeMonth[] = [7, 8, 9, 10, 11, 12].flatMap((month) =>
  UNITS.map(([code, name, , fee]) => ({
    month: `2026-${String(month).padStart(2, "0")}-01`,
    as_of: month === 12 ? TODAY : `2026-${String(month).padStart(2, "0")}-28`,
    unit_code: code,
    unit_name: name,
    amount: Math.round((fee * month) / 1200) * 100,
    fees: 3,
    missing: 0,
    known: true,
    before_panel: false,
  })),
);

export const DEPARTMENTS: DepartmentRow[] = (
  [
    ["social_media", "Social media", "Tara M.", 3, 1, 1, "submitted", "amber"],
    ["seo", "SEO", "Neel A.", 3, 3, 0, "missing", "red"],
    ["ai", "AI", null, 2, 0, 0, null, "green"],
  ] as const
).map(([code, name, lead, open, overdue, blocked, state, health]) => ({
  id: `id-${code}`,
  code,
  name,
  unit_code: "agency",
  unit_name: "Kiganto Agency",
  lead_id: lead && `lead-${code}`,
  lead_name: lead,
  people: 5,
  open,
  overdue,
  blocked,
  update_state: state,
  last_update: lead && "2026-12-27",
  health,
}));

export const TEAM: TeamRow[] = [
  {
    person_id: "p1",
    name: "Neel A.",
    role: "team_lead",
    designation: "Head of SEO",
    is_lead: true,
    brands: 6,
    open: 3,
    overdue: 1,
    blocked: 0,
    update_state: "missing",
    last_update: null,
    reads_work: true,
  },
  {
    person_id: "p2",
    name: "Leela S.",
    role: "employee",
    designation: null,
    is_lead: false,
    brands: 2,
    open: 1,
    overdue: 0,
    blocked: 0,
    update_state: "not_shown",
    last_update: null,
    reads_work: false,
  },
];

/** What the functions of the home answer, for a role. `more` changes some of them; null there: it fails; "none": it is not of the role. */
export function answers(
  role: AppRole,
  more: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  const top = isTop(role);
  const scoped = [
    "digital_marketing_head",
    "operations_head",
    "team_lead",
  ].includes(role);
  const none = { total: 0, rows: [] };
  return {
    home_alerts: ALERTS,
    latest_changes: [],
    home_work: WORK(top || scoped ? "attention" : "mine"),
    home_meetings: MEETINGS,
    home_decisions:
      top || scoped || role === "sales_head" || role === "account_manager"
        ? DECISIONS
        : "none",
    home_brands_cards: ["hr", "talent", "finance", "portal_admin"].includes(
      role,
    )
      ? none
      : {
          total: 8,
          rows: [
            brand(),
            brand({
              id: "b3",
              slug: "aurum",
              name: "Aurum Jewels",
              health: null,
              ads: null,
            }),
            brand({
              id: "b4",
              slug: "vista",
              name: "Vista Realty",
              health: "red",
              content: null,
            }),
            brand({
              id: "b5",
              slug: "pixel",
              name: "Pixel Labs",
              health: "green",
            }),
          ],
        },
    home_cross_sell: top ? PITCH : "none",
    home_fee_months: top ? FEES : [],
    departments_overview: top || scoped ? DEPARTMENTS : [],
    department_team: TEAM,
    daily_update_board: [
      { person_id: ME_ID, day: TODAY, status: "due", person_name: "Asha" },
    ],
    home_records: {
      total: 8,
      amount: null,
      missing: 0,
      from: 0,
      rows: [
        {
          type: "person",
          id: "p9",
          key: "not_signed_in",
          at: "2026-12-01T18:30:00Z",
          amount: null,
          missing: false,
          who: null,
          label: "Ravi K.",
          path: pathOf("people", "p9"),
        },
      ],
    },
    audit_coverage: [],
    can_see_kpi_scope: true,
    kpi_scorecard: [],
    ...more,
  };
}
const ME_ID = "a0000000-0000-4000-8000-000000000001";

/** A client whose functions give `answers`, and whose tables are empty unless `tables` has rows for them. */
export function clientOf(
  role: AppRole,
  given: Readonly<Record<string, unknown>>,
  tables: Readonly<Record<string, unknown>> = {},
) {
  const query = (data: unknown): unknown => {
    let one = false;
    const proxy: unknown = new Proxy(
      {},
      {
        get: (_, name: string) =>
          name === "then"
            ? (resolve: (value: unknown) => void) =>
                resolve({
                  data:
                    data === "none"
                      ? null
                      : one && Array.isArray(data)
                        ? (data[0] ?? null)
                        : data,
                  error: data === null ? { message: "timeout" } : null,
                })
            : () => {
                one ||= name === "maybeSingle" || name === "single";
                return proxy;
              },
      },
    );
    return proxy;
  };
  return {
    from: (table: string) =>
      query(
        tables[table] ??
          (table === "role_profiles"
            ? [{ home_page: `home/${role}` }]
            : table === "decisions"
              ? DECISIONS.rows.map(({ id }) => ({ id, brand: null }))
              : []),
      ),
    rpc: (name: string, args: { p_tiles?: TileId[] } = {}) => {
      if (name !== "home_section" || name in given)
        return query(given[name] ?? null);
      return query({
        tiles: Object.fromEntries(
          (args.p_tiles ?? []).map((id) => [id, tile(id)]),
        ),
        rows: [],
        units: isTop(role)
          ? UNITS.map(([code, name]) => ({ id: `id-${code}`, code, name }))
          : null,
        departments: DEPARTMENTS.slice(0, 2),
      });
    },
  };
}
