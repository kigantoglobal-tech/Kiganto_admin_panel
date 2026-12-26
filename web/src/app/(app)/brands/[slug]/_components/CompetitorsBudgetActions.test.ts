import { beforeEach, describe, expect, it, vi } from "vitest";

const requireMe = vi.fn(async () => ({ role: "employee" }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let result: { data: unknown; error: unknown };
let rows: Record<string, { data: unknown; error: unknown }>;
let rights: unknown;
const rpc = vi.fn();
const filters: unknown[][] = [];
const writes: [string, string, Record<string, unknown>][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: unknown) => {
      rpc(name, args);
      return name.startsWith("can_") ? { data: rights, error: null } : result;
    },
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq", "order", "limit"])
        query[step] = (...args: unknown[]) => {
          filters.push([step, ...args]);
          return query;
        };
      for (const kind of ["insert", "update"])
        query[kind] = (row: Record<string, unknown>) => {
          writes.push([table, kind, row]);
          return query;
        };
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(rows[table] ?? result).then(resolve);
      return query;
    },
  }),
}));

const {
  saveCompetitor,
  saveCounts,
  saveRecommendation,
  setCompetitorArchived,
} = await import("./CompetitorsActions");
const { approveBudgetPlan, saveBudgetPlan } = await import("./BudgetActions");
const { loadCompetitors } = await import("./CompetitorsData");
const { loadBudget } = await import("./BudgetData");

const ID = "31000000-0000-4000-8000-000000000001";
const BRAND = "b0000000-0000-4000-8000-000000000001";
const SEEN = "2026-12-21T05:00:00.123456+00:00";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
};
const plan = (
  splits: [string, string, string][],
  more: Record<string, string> = {},
) => {
  const data = form({
    brand_id: BRAND,
    month: "2027-01",
    total: "1,00,000",
    ...more,
  });
  splits.forEach(([channel, share, reason], i) => {
    data.append("row", `k${i}`);
    data.append("channel", channel);
    data.append("share", share);
    data.append("reason", reason);
  });
  return data;
};

beforeEach(() => {
  result = { data: [{ id: ID }], error: null };
  rows = {};
  rights = false;
  requireMe.mockClear();
  rpc.mockClear();
  filters.length = 0;
  writes.length = 0;
});

describe("every action and loader", () => {
  it("asks who is signed in before anything else", async () => {
    requireMe.mockRejectedValue(new Error("signed out"));
    for (const call of [
      () => saveCompetitor({}, form({})),
      () => saveCounts({}, form({})),
      () => saveRecommendation({}, form({})),
      () => setCompetitorArchived({}, form({})),
      () => saveBudgetPlan({}, form({})),
      () => approveBudgetPlan({}, form({})),
      () => loadCompetitors(BRAND),
      () => loadBudget(BRAND),
    ])
      await expect(call()).rejects.toThrow("signed out");
    expect(writes).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
    requireMe.mockResolvedValue({ role: "employee" });
  });
});

describe("a competitor", () => {
  it("is added with the ids out of the addresses that were pasted", async () => {
    const state = await saveCompetitor(
      {},
      form({
        brand_id: BRAND,
        name: " Rival ",
        website: "",
        meta_page_id:
          "https://www.facebook.com/ads/library/?country=IN&view_all_page_id=123456789",
        google_advertiser_id:
          "https://adstransparency.google.com/advertiser/AR01234567890123?region=IN",
        notes: "",
      }),
    );
    expect(state).toEqual({ saved: true });
    expect(writes).toEqual([
      [
        "competitors",
        "insert",
        {
          brand_id: BRAND,
          name: "Rival",
          website: null,
          meta_page_id: "123456789",
          google_advertiser_id: "AR01234567890123",
          notes: null,
        },
      ],
    ]);
  });

  it("is refused with the field named, and what was typed handed back", async () => {
    const values = {
      brand_id: BRAND,
      name: "",
      website: "javascript:alert(1)",
      meta_page_id: "rival",
      google_advertiser_id: "12",
    };
    const state = await saveCompetitor({}, form(values));
    expect(Object.keys(state.fields ?? {})).toEqual([
      "name",
      "website",
      "meta_page_id",
      "google_advertiser_id",
    ]);
    expect(state.values).toEqual(values);
    expect(writes).toEqual([]);
  });

  it("is changed only while it is the one that was shown", async () => {
    const values = { id: ID, seen: SEEN, name: "Rival" };
    result = { data: [{ updated_at: "later", name: "Rival" }], error: null };
    expect(await saveCompetitor({}, form(values))).toEqual({
      saved: true,
      stored: { updated_at: "later", name: "Rival" },
    });
    expect(filters).toContainEqual(["eq", "updated_at", SEEN]);
    result = { data: [], error: null };
    expect(await saveCompetitor({}, form(values))).toMatchObject({
      stale: true,
      values,
    });
  });

  it("says in our own words when the name is taken", async () => {
    result = {
      data: null,
      error: {
        code: "23505",
        message: 'violates "competitors_name_once" secret',
      },
    };
    const state = await saveCompetitor(
      {},
      form({ brand_id: BRAND, name: "x" }),
    );
    expect(state.error).toBe(
      "This brand already has a competitor with this name.",
    );
  });

  it("is archived through the function", async () => {
    await setCompetitorArchived({}, form({ id: ID, archived: "true" }));
    expect(rpc).toHaveBeenCalledWith("set_competitor_archived", {
      p_competitor_id: ID,
      p_archived: true,
    });
  });
});

describe("this week's counts", () => {
  const values = {
    id: ID,
    week: "2026-12-21",
    seen: "",
    active_ads_meta: "0",
    active_ads_google: "",
    posts_per_week: "4.5",
    differentiators: "",
    "format:Reels": "on",
  };

  it("sends 0 as 0 and an empty field as not counted (G-10)", async () => {
    result = { data: SEEN, error: null };
    const state = await saveCounts({}, form(values));
    expect(rpc).toHaveBeenCalledWith("save_competitor_snapshot", {
      p_competitor_id: ID,
      p_active_ads_meta: 0,
      p_active_ads_google: null,
      p_main_formats: ["Reels"],
      p_channels: null,
      p_posts_per_week: 4.5,
      p_differentiators: null,
      p_week: "2026-12-21",
      p_seen: null,
    });
    expect(state.stored).toMatchObject({
      updated_at: SEEN,
      version: `2026-12-21 ${SEEN}`,
      active_ads_google: null,
      main_formats: ["Reels"],
    });
  });

  it("refuses what is not a count", async () => {
    for (const bad of ["-1", "1.5", "many", "1e3", "99999999"]) {
      const state = await saveCounts(
        {},
        form({ ...values, active_ads_meta: bad }),
      );
      expect(state.fields, bad).toHaveProperty("active_ads_meta");
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("does not file last week's numbers under a new week (L-3)", async () => {
    result = {
      data: null,
      error: {
        code: "22023",
        message: "A new week has started since this page was opened",
      },
    };
    const state = await saveCounts({}, form(values));
    expect(state).toMatchObject({ stale: true, values });
    expect(state.error).toMatch(/^Nothing was saved\. A new week/);
  });

  it("does not save over counts that were not shown", async () => {
    result = {
      data: null,
      error: {
        code: "22023",
        message: "These counts were changed after this page was opened",
      },
    };
    expect(await saveCounts({}, form(values))).toMatchObject({
      stale: true,
      values,
    });
  });
});

describe("a recommendation", () => {
  it("starts open, and keeps its status in a known form", async () => {
    await saveRecommendation(
      {},
      form({ brand_id: BRAND, text: "More reels", source: "" }),
    );
    expect(writes[0]).toEqual([
      "recommendations",
      "insert",
      { brand_id: BRAND, text: "More reels", source: null, status: "open" },
    ]);
    const state = await saveRecommendation(
      {},
      form({ id: ID, seen: SEEN, text: "x", source: "rumour", status: "gone" }),
    );
    expect(Object.keys(state.fields ?? {})).toEqual(["source", "status"]);
  });
});

describe("a budget plan", () => {
  const TWO: [string, string, string][] = [
    ["Meta", "33.33", "Sales"],
    ["Google", "66.67", "Search"],
  ];

  it("is stored in paise, with the shares as typed and no amounts", async () => {
    expect(await saveBudgetPlan({}, plan(TWO))).toEqual({ saved: true });
    expect(writes).toEqual([
      [
        "budget_plans",
        "insert",
        {
          brand_id: BRAND,
          month: "2027-01-01",
          total: 10000000,
          splits: [
            { channel: "Meta", share_pct: 33.33, reason: "Sales" },
            { channel: "Google", share_pct: 66.67, reason: "Search" },
          ],
        },
      ],
    ]);
  });

  it("has to make exactly 100%", async () => {
    const state = await saveBudgetPlan(
      {},
      plan([
        ["Meta", "33.33", "a"],
        ["Google", "66.66", "b"],
      ]),
    );
    expect(state.fields).toEqual({
      shares: "The shares add up to 99.99%. Make them 100%.",
    });
    expect(writes).toEqual([]);
  });

  it("names the row of every mistake", async () => {
    const state = await saveBudgetPlan(
      {},
      plan(
        [
          ["Meta", "0", "a"],
          [" meta ", "50", " "],
          ["", "33.333", "c"],
        ],
        { month: "", total: "lots" },
      ),
    );
    expect(Object.keys(state.fields ?? {}).sort()).toEqual([
      "channel-k1",
      "channel-k2",
      "month",
      "reason-k1",
      "share-k0",
      "share-k2",
      "total",
    ]);
    expect((await saveBudgetPlan({}, plan([]))).fields).toHaveProperty(
      "shares",
    );
  });

  it("never sends a status, and saves only over the version shown", async () => {
    result = { data: [], error: null };
    const state = await saveBudgetPlan({}, plan(TWO, { id: ID, seen: SEEN }));
    expect(state.stale).toBe(true);
    expect(Object.keys(writes[0][2])).toEqual(["month", "total", "splits"]);
    expect(filters).toContainEqual(["eq", "updated_at", SEEN]);
  });

  it("is approved in the version that was shown, and no other", async () => {
    await approveBudgetPlan({}, form({ id: ID, seen: SEEN }));
    expect(rpc).toHaveBeenCalledWith("approve_budget_plan", {
      p_plan_id: ID,
      p_seen: SEEN,
    });
    rpc.mockClear();
    expect((await approveBudgetPlan({}, form({ id: ID }))).error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
    result = {
      data: null,
      error: {
        code: "22023",
        message: "The plan was changed after this page was opened",
      },
    };
    const state = await approveBudgetPlan({}, form({ id: ID, seen: SEEN }));
    expect(state.saved).toBeUndefined();
    expect(state.error).toMatch(/^Nothing was approved\./);
  });
});

describe("the loaders", () => {
  const blank = {
    active_ads_meta: null,
    active_ads_google: null,
    main_formats: null,
    channels: null,
    posts_per_week: null,
    differentiators: null,
    updated_at: SEEN,
    counter: null,
  };

  it("reads the empty row of the Monday job as not filled in, and sorts the weeks", async () => {
    vi.useFakeTimers({
      now: new Date("2026-12-27T19:00:00Z"),
      toFake: ["Date"],
    });
    // Monday 28 December, 00:30 in India.
    rows.competitors = {
      data: [
        {
          id: ID,
          name: "Rival",
          archived_at: null,
          snapshots: [
            { ...blank, captured_on: "2026-12-28" },
            { ...blank, captured_on: "2026-12-21", active_ads_meta: 0 },
          ],
        },
        { id: "x", name: "Old", archived_at: SEEN, snapshots: [] },
      ],
      error: null,
    };
    rows.recommendations = { data: null, error: { code: "x" } };
    const load = await loadCompetitors(BRAND);
    vi.useRealTimers();
    expect(load).toMatchObject({
      monday: "2026-12-28",
      recommendations: null,
      mayEdit: false,
      mayCount: true, // an employee who can open the brand
    });
    expect(load?.active[0].week).toBeNull();
    expect(load?.active[0].earlier.map((w) => w.captured_on)).toEqual([
      "2026-12-21",
    ]);
    expect(load?.archived).toHaveLength(1);
  });

  it("does not show a failed read as nothing", async () => {
    rows.competitors = { data: null, error: { code: "x" } };
    rows.budget_plans = { data: null, error: { code: "x" } };
    expect(await loadCompetitors(BRAND)).toBeNull();
    expect(await loadBudget(BRAND)).toBeNull();
  });
});
