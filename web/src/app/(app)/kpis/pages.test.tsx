import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { ScorecardChoice } from "./_lib/model";
import type { PersonWork, Scores } from "./_lib/performance";
import { kpiRow, NO_SUMS, personWork } from "./_lib/testing";

const requireMe = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const data = {
  loadScorecard: vi.fn(),
  loadChoices: vi.fn(),
  loadRecords: vi.fn(),
  loadChanges: vi.fn(),
  scopeOfOwner: vi.fn(),
  loadPerformance: vi.fn(),
};
vi.mock("./_components/performance-data", () => ({
  loadPerformance: () => data.loadPerformance(),
}));
vi.mock("./_components/scorecard-data", () => ({
  RECORDS_PER_PAGE: 25,
  loadScorecard: (...a: unknown[]) => data.loadScorecard(...a),
  loadChoices: () => data.loadChoices(),
  loadRecords: (...a: unknown[]) => data.loadRecords(...a),
  loadChanges: (...a: unknown[]) => data.loadChanges(...a),
  scopeOfOwner: (...a: unknown[]) => data.scopeOfOwner(...a),
}));
vi.mock("./_components/TargetsTab", () => ({
  TargetsTab: ({ asked }: { asked: string | null }) => (
    <p>targets for {asked}</p>
  ),
}));
vi.mock("@/components/threads/PageRemarksBar", () => ({
  PageRemarksBar: () => null,
}));
vi.mock("@/components/threads/KpiRemarkButton", () => ({
  KpiRemarkButton: ({ label }: { label: string }) => (
    <button type="button">{`Remarks on ${label}`}</button>
  ),
}));
const { default: KpisPage } = await import("./page");
const { default: KpiPage } = await import("./[code]/[[...scorecard]]/page");

const me = meFor("business_head");
const OTHER = "a0000000-0000-4000-8000-00000000000b";
const choice = (over: Partial<ScorecardChoice>): ScorecardChoice => ({
  scope_type: "person",
  scope_id: me.person.id,
  name: "Me",
  detail: "business_head",
  can_set: false,
  ...over,
});
const past = [
  {
    start: "2026-12-07",
    end: "2026-12-13",
    num: null,
    den: null,
    value: null,
    target: null,
    complete: false,
    failed: false,
  },
  {
    start: "2026-12-14",
    end: "2026-12-20",
    num: 4,
    den: 6,
    value: 4,
    target: 5,
    complete: true,
    failed: false,
  },
];
beforeEach(() => {
  requireMe.mockResolvedValue(me);
  data.scopeOfOwner.mockImplementation(async (id: string) => ({
    type: "department",
    id,
  }));
  data.loadChoices.mockResolvedValue([choice({})]);
  data.loadScorecard.mockImplementation(async (scope: unknown) => ({
    scope,
    name: "Asha T.",
    finished: false,
    tiles: [kpiRow({ past })],
  }));
  data.loadRecords.mockResolvedValue({
    total: 30,
    from: 0,
    closed: 23,
    records: [
      { type: "project", label: "PRJ-1 · Launch", path: "/projects/PRJ-1" },
      { type: "ad_creative", label: null, path: null },
    ],
  });
  data.loadChanges.mockResolvedValue([]);
});
afterEach(cleanup);

const kpis = async (query: Record<string, string> = {}) =>
  render(await KpisPage({ searchParams: Promise.resolve(query) }));
const kpi = async (
  scorecard: string[] | undefined,
  query: Record<string, string> = {},
) =>
  render(
    await KpiPage({
      params: Promise.resolve({ code: "FND-01", scorecard }),
      searchParams: Promise.resolve(query),
    }),
  );

describe("/kpis", () => {
  it("opens the viewer's own scorecard; one choice needs no picker and no targets tab", async () => {
    await kpis();
    expect(
      screen.getByRole("heading", { level: 1, name: "Your scorecard" }),
    ).toBeInTheDocument();
    expect(data.loadScorecard).toHaveBeenLastCalledWith(
      { type: "person", id: me.person.id },
      { finished: false },
    );
    expect(screen.queryByLabelText("Scorecard of")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Targets and weights" }),
    ).not.toBeInTheDocument();
  });

  it("offers every scorecard the viewer may open, in groups", async () => {
    data.loadChoices.mockResolvedValue([
      choice({}),
      choice({ scope_type: "company", scope_id: null, name: "Company" }),
      choice({ scope_type: "unit", scope_id: OTHER, name: "Studio" }),
    ]);
    await kpis({ unit: OTHER, period: "finished" });
    const select = screen.getByLabelText("Scorecard of");
    expect(select).toHaveValue(`unit:${OTHER}`);
    expect(within(select).getAllByRole("option")).toHaveLength(3);
    expect(data.loadScorecard).toHaveBeenLastCalledWith(
      { type: "unit", id: OTHER },
      { finished: true },
    );
  });

  it("shows an open scorecard that is no choice in the picker, not somebody else's name", async () => {
    data.loadChoices.mockResolvedValue([
      choice({ scope_type: "company", scope_id: null, name: "Company" }),
      choice({}),
    ]);
    await kpis({ department: OTHER });
    const select = screen.getByLabelText("Scorecard of");
    expect(select).toHaveValue(`department:${OTHER}`);
    expect(select).toHaveDisplayValue("Asha T.");
    cleanup();
    data.loadScorecard.mockResolvedValue(null);
    await kpis({ department: OTHER });
    expect(screen.getByLabelText("Scorecard of")).toHaveDisplayValue(
      "Choose one",
    );
  });

  it("finds the department a remark's Go to leads to", async () => {
    await kpis({ person: OTHER });
    expect(data.loadScorecard).toHaveBeenLastCalledWith(
      { type: "department", id: OTHER },
      { finished: false },
    );
  });

  it("explains no access without a name, and a failed read apart from it", async () => {
    data.loadScorecard.mockResolvedValue(null);
    await kpis({ person: OTHER });
    expect(
      screen.getByRole("heading", {
        name: "You do not have access to this scorecard",
      }),
    ).toBeInTheDocument();
    cleanup();
    data.loadScorecard.mockResolvedValue("error");
    await kpis();
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
  });

  it("shows the targets tab only to whoever sets some", async () => {
    await kpis({ tab: "targets" });
    expect(screen.queryByText(/^targets for/)).not.toBeInTheDocument();
    cleanup();
    data.loadChoices.mockResolvedValue([choice({ can_set: true })]);
    await kpis({ tab: "targets", for: "role:founder" });
    expect(screen.getByText("targets for role:founder")).toBeInTheDocument();
  });
});

const ANN = "a0000000-0000-4000-8000-0000000000a1";
const BOB = "a0000000-0000-4000-8000-0000000000b2";
const PEOPLE: PersonWork[] = [
  personWork({ person_id: ANN, name: "Ann T.", overdue_now: 2 }),
  personWork({
    person_id: BOB,
    name: "Bob T.",
    role: "hr",
    department_id: OTHER,
    department: "HR",
    tasks_due: 0,
    closure_num: 0,
    closure_den: 0,
    on_time_num: 0,
    updates_num: 0,
    updates_den: 0,
    owes_updates: false,
    quality_num: 0,
    quality_den: 0,
    review_state: "draft",
    review_id: ANN,
    review_due_on: "2020-01-31",
    review_is_mine: true,
  }),
];
const SCORES: Scores = {
  rule: {
    closure: 30,
    on_time: 30,
    updates: 20,
    quality: 20,
    min_tasks: 5,
    min_updates: 5,
    min_reviews: 3,
    low: 75,
  },
  people: [
    { id: ANN, score: 84, before: 81, lacks: [] },
    { id: BOB, score: null, before: null, lacks: ["tasks", "reviews"] },
  ],
};

describe("/kpis, the table of people", () => {
  beforeEach(() => {
    data.loadChoices.mockResolvedValue([
      choice({}),
      choice({ scope_id: ANN, name: "Ann T.", detail: "employee" }),
      choice({ scope_type: "department", scope_id: OTHER, name: "HR" }),
    ]);
    data.loadPerformance.mockResolvedValue({
      people: PEOPLE,
      scores: SCORES,
      failed: false,
    });
  });
  const rows = () =>
    screen
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.textContent);

  it("is what whoever has people in their scope sees first", async () => {
    await kpis();
    expect(
      screen.getByRole("heading", { level: 1, name: "Performance" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "People" })).toHaveAttribute(
      "aria-current",
    );
    expect(data.loadScorecard).not.toHaveBeenCalled();
    expect(
      screen
        .getByRole("group", { name: "Performance in numbers" })
        .textContent?.replace(/\s+/g, " "),
    ).toBe(
      "2 People84 Average score of 1 with a score90% On-time delivery1 Updated today0 Below 751 Reviews due",
    );
  });

  it("shows the score with its trend, says why somebody has none, and nothing due as such", async () => {
    await kpis();
    const [ann, bob] = rows();
    expect(ann).toMatch(
      /^Ann T\.Employee · SEO84Up 3 points80%90%18 of 2075%2/,
    );
    expect(bob).toMatch(
      /^Bob T\.HR · HRNo score yetToo few tasks due and first reviewsNone dueNone dueNot askedNo reviews0Write review$/,
    );
    expect(screen.getByRole("link", { name: /^Write review/ })).toHaveAttribute(
      "href",
      `/people/${BOB}?tab=reviews&review=${ANN}`,
    );
    expect(screen.getByText(/^Score = 30% task closure/)).toBeInTheDocument();
  });

  it("says of a score the viewer may not read that it is not shown, and nothing else", async () => {
    data.loadPerformance.mockResolvedValue({
      people: [
        PEOPLE[0],
        { ...PEOPLE[1], ...NO_SUMS, overdue_now: null, open_now: null },
      ],
      scores: { ...SCORES, people: [SCORES.people[0]] },
      failed: false,
    });
    await kpis();
    // Its rates neither: it is made of them. HR reads nobody's tasks, which is not 0.
    expect(rows()[1]).toBe(
      `Bob T.HR · HR${"Not shown to you".repeat(5)}— not visible to youWrite review`,
    );
  });

  it("has no trace of a score for whoever may not see one, whatever the address asks for", async () => {
    requireMe.mockResolvedValue(meFor("team_lead"));
    data.loadPerformance.mockResolvedValue({
      people: PEOPLE.map((p) => ({ ...p, ...NO_SUMS })),
      scores: null,
      failed: false,
    });
    for (const query of [
      {},
      { sort: "-score" },
      { sort: "score" },
      { sort: "-closure" },
    ]) {
      const { container } = await kpis(query as Record<string, string>);
      expect(container.innerHTML).not.toMatch(
        /scores?\b|average|below|75\b(?!%)|trend|points?\b/i,
      );
      // Open and overdue tasks, today's update, the review; no empty columns of rates.
      expect(rows()).toEqual([
        "Ann T.Employee · SEO32SubmittedNot planned",
        "Bob T.HR · HR30Not due todayWrite review",
      ]);
      expect(container).not.toHaveTextContent(/closure|on.time|quality|rates/i);
      expect(
        screen.getByText(/KPIs stands on their own scorecard/),
      ).toBeInTheDocument();
      cleanup();
    }
  });

  it("says when records of somebody were left out", async () => {
    data.loadPerformance.mockResolvedValue({
      people: [personWork({ unknown: 2 })],
      scores: SCORES,
      failed: false,
    });
    await kpis();
    expect(rows()[0]).toMatch(/Data incomplete: 2 without a time left out/);
  });

  it("opens a person's scorecard under the row", async () => {
    await kpis({ open: ANN });
    expect(data.loadScorecard).toHaveBeenLastCalledWith({
      type: "person",
      id: ANN,
    });
    const open = screen.getByRole("link", { name: "Ann T.", expanded: true });
    expect(open).toHaveAttribute("href", `/kpis?sort=-score#person-${ANN}`);
    expect(
      screen.getByRole("heading", { level: 3, name: "Founder scorecard" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/3 open tasks · manager Lead T\./)).toBeVisible();
    cleanup();
    // Somebody who is not in the list opens nothing.
    data.loadScorecard.mockClear();
    await kpis({ open: OTHER });
    expect(data.loadScorecard).not.toHaveBeenCalled();
  });

  it("filters by department and sorts by a column, in the address", async () => {
    await kpis({ department_of: OTHER });
    expect(rows()).toHaveLength(1);
    expect(screen.getByLabelText("Department")).toHaveValue(OTHER);
    cleanup();
    await kpis({ sort: "-name" });
    expect(rows()[0]).toMatch(/^Bob/);
    expect(
      screen.getByRole("columnheader", { name: "Person" }),
    ).toHaveAttribute("aria-sort", "descending");
  });

  it("keeps the scorecards one link away: departments, one's own, a finished period", async () => {
    await kpis({ view: "department" });
    expect(data.loadScorecard).toHaveBeenLastCalledWith(
      { type: "department", id: OTHER },
      { finished: false },
    );
    expect(
      screen.getByRole("link", { name: "Departments and units" }),
    ).toHaveAttribute("aria-current");
    cleanup();
    await kpis({ person: me.person.id });
    expect(
      screen.getByRole("heading", { level: 1, name: "Your scorecard" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Your scorecard" }),
    ).toHaveAttribute("aria-current");
  });

  it("says that the other scorecards could not be loaded, and still shows one's own", async () => {
    data.loadChoices.mockResolvedValue(null);
    await kpis();
    expect(
      screen.getByRole("heading", { level: 1, name: "Your scorecard" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The other scorecards could not be loaded.",
    );
  });

  it("says when the people or, to the three, the scores could not be read", async () => {
    data.loadPerformance.mockResolvedValue(null);
    await kpis();
    expect(screen.getByText(/people could not be loaded/)).toBeInTheDocument();
    cleanup();
    data.loadPerformance.mockResolvedValue({
      people: PEOPLE,
      scores: null,
      failed: true,
    });
    await kpis();
    expect(
      screen.getByRole("heading", { name: "The scores could not be loaded" }),
    ).toBeInTheDocument();
    expect(rows()).toHaveLength(2);
  });
});

describe("/kpis/[code]", () => {
  it("names the KPI and whose scorecard it is, from the address", async () => {
    await kpi(["department", OTHER]);
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Company project health · Asha T.",
      }),
    ).toBeInTheDocument();
    expect(data.loadScorecard).toHaveBeenLastCalledWith(
      { type: "department", id: OTHER },
      { code: "FND-01", finished: false },
    );
    expect(
      screen.getByRole("button", {
        name: "Remarks on Company project health · Asha T.",
      }),
    ).toBeInTheDocument();
  });

  it("opens the viewer's own for an older link", async () => {
    await kpi(undefined, { thread: OTHER });
    expect(data.loadScorecard).toHaveBeenLastCalledWith(
      { type: "person", id: me.person.id },
      { code: "FND-01", finished: false },
    );
  });

  it("keeps to the finished period it was opened from: number, records and the way back", async () => {
    await kpi(["person", OTHER], { period: "finished" });
    expect(data.loadScorecard).toHaveBeenLastCalledWith(
      { type: "person", id: OTHER },
      { code: "FND-01", finished: true },
    );
    const link = (name: string | RegExp) => screen.getByRole("link", { name });
    expect(link("Last finished period")).toHaveAttribute("aria-current");
    expect(link("Latest period")).toHaveAttribute(
      "href",
      `/kpis/FND-01/person/${OTHER}`,
    );
    expect(link("More records")).toHaveAttribute(
      "href",
      `/kpis/FND-01/person/${OTHER}?period=finished&records=25#kpi-records`,
    );
    expect(link(/^Back to/)).toHaveAttribute(
      "href",
      `/kpis?person=${OTHER}&period=finished`,
    );
  });

  it("shows several numbers side by side, and rupees in rupees", async () => {
    data.loadScorecard.mockResolvedValue({
      scope: { type: "person", id: OTHER },
      name: "Asha T.",
      finished: false,
      tiles: [
        kpiRow({
          actual: null,
          numerator: null,
          denominator: 0,
          target: 5,
          counted: "Spend per lead, in paise: platform leads.",
          breakdown: [
            { by: "status", key: "split_only", num: 1 },
            { by: "roas", key: "google", num: 1.5 },
          ],
          past: [
            { ...past[1], value: null, num: null, target: null, split: true },
          ],
        }),
      ],
    });
    await kpi(["person", OTHER]);
    expect(screen.getByRole("heading", { name: "Google" })).toBeVisible();
    expect(screen.getByText("Not compared with a target")).toBeVisible();
    expect(screen.queryByText("Nothing due")).not.toBeInTheDocument();
    expect(screen.getByText(/Spend per lead: platform leads/)).toBeVisible();
  });

  it("shows what it reads with who fills it, from the spec", async () => {
    await kpi(["person", OTHER]);
    const table = screen.getByRole("table", { name: /^What .* reads/ });
    expect(within(table).getByText("Projects: health")).toBeInTheDocument();
    expect(within(table).getAllByText(/Team Lead/).length).toBeGreaterThan(0);
  });

  it("links the records that may be opened and counts the others", async () => {
    await kpi(["person", OTHER], { records: "0" });
    expect(
      screen.getByRole("link", { name: "PRJ-1 · Launch" }),
    ).toHaveAttribute("href", "/projects/PRJ-1");
    expect(
      screen.getByText(/1 to 25 of 30 records.*23 of these you may not open/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "More records" })).toHaveAttribute(
      "href",
      `/kpis/FND-01/person/${OTHER}?records=25#kpi-records`,
    );
  });

  it("draws the periods with a table beside it; a missing one is said, not 0", async () => {
    await kpi(["person", OTHER]);
    expect(
      screen.getByRole("img", { name: /latest number is 4 of 6/ }),
    ).toBeInTheDocument();
    const table = screen.getByRole("table", { name: /period by period/ });
    expect(within(table).getByText("Data incomplete")).toBeInTheDocument();
    expect(within(table).getByText("4 of 6")).toBeInTheDocument();
    expect(within(table).queryByText("0")).not.toBeInTheDocument();
  });

  it("shows no figure and no remarks of a KPI that is not shown to the viewer", async () => {
    data.loadScorecard.mockResolvedValue({
      scope: { type: "person", id: OTHER },
      name: "Asha T.",
      tiles: [
        kpiRow({
          hidden: true,
          measurement_id: null,
          actual: null,
          active: null,
        }),
      ],
    });
    await kpi(["person", OTHER]);
    expect(screen.getByText("Not shown to you")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("Records counted")).not.toBeInTheDocument();
    expect(data.loadChanges).not.toHaveBeenCalled();
  });

  it("explains a KPI that is not on the scorecard, and a broken address", async () => {
    data.loadScorecard.mockResolvedValue({ scope: {}, name: "x", tiles: [] });
    await kpi(["person", OTHER]);
    expect(
      screen.getByRole("heading", { name: /not on a scorecard you can open/ }),
    ).toBeInTheDocument();
    cleanup();
    data.loadScorecard.mockClear();
    await kpi(["person", "nonsense"]);
    expect(data.loadScorecard).not.toHaveBeenCalled();
  });
});
