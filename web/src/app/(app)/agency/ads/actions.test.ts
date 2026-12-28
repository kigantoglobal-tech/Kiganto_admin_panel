import { beforeEach, describe, expect, it, vi } from "vitest";
import { asksStudio } from "./_lib/model";

const requireMe = vi.fn(async () => ({
  role: "team_lead",
  person: { id: "me" },
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

let result: { data: unknown; error: unknown };
/** One answer after the other, when a call makes two requests that differ. */
let next: (() => typeof result) | null = null;
const rpc = vi.fn();
const filters: unknown[][] = [];
const writes: [string, string, Record<string, unknown>][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const chain = () => {
      const query: Record<string, unknown> = {};
      for (const step of [
        "select",
        "eq",
        "is",
        "or",
        "in",
        "gte",
        "lte",
        "neq",
        "order",
        "limit",
        "maybeSingle",
      ])
        query[step] = (...args: unknown[]) => {
          filters.push([step, ...args]);
          return query;
        };
      for (const kind of ["insert", "update"])
        query[kind] = (row: Record<string, unknown>) => {
          writes.push([table, kind, row]);
          return query;
        };
      let table = "";
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(next ? next() : result).then(resolve);
      return { query, on: (name: string) => ((table = name), query) };
    };
    return {
      rpc: (name: string, args: unknown) => {
        rpc(name, args);
        return chain().query;
      },
      from: (name: string) => chain().on(name),
    };
  },
}));

const actions = await import("./actions");
const data = await import("./_lib/data");

const ID = "54000000-0000-4000-8000-000000000001";
const BRAND = "b0000000-0000-4000-8000-000000000001";
const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};
const NEW = {
  brand_id: BRAND,
  platform: "meta",
  external_id: "123456789",
  currency: "inr",
  time_zone: "Asia/Kolkata",
};

beforeEach(() => {
  result = { data: [{ id: ID }], error: null };
  requireMe.mockClear();
  rpc.mockClear();
  filters.length = 0;
  writes.length = 0;
});

describe("every action and loader", () => {
  it("asks who is signed in before anything else", async () => {
    requireMe.mockRejectedValue(new Error("signed out"));
    const calls = [
      ...Object.values(actions).map((action) => () => action({}, form({}))),
      () => data.loadAccounts("month"),
      () => data.loadAccount(ID),
      () => data.loadDays([ID], "2026-12-01", "2026-12-02"),
      () => data.loadCampaigns(ID, "month"),
      () => data.loadAds(ID),
      () => data.loadChanges(ID),
      () => data.loadChecks(ID),
      () => data.loadOwners(BRAND),
      () => data.loadToday([]),
      () => data.loadLinks(BRAND),
      () => data.loadAsked([ID]),
      () => data.loadStudioItems(BRAND),
      () => data.loadBrands(),
      () => data.loadBrandRights(BRAND),
    ];
    expect(Object.keys(actions)).toHaveLength(10);
    for (const call of calls)
      await expect(call()).rejects.toThrow("signed out");
    expect(filters).toEqual([]);
    requireMe.mockResolvedValue({ role: "team_lead", person: { id: "me" } });
  });
});

describe("entering an account", () => {
  it("saves it and goes to it; it does not say that it is connected", async () => {
    await expect(
      actions.addAccount(
        {},
        form({ ...NEW, daily_cap: "10,000", roas_floor: "2.5", owner_id: "" }),
      ),
    ).rejects.toThrow(`REDIRECT /agency/ads/${ID}`);
    expect(writes).toEqual([
      [
        "ad_accounts",
        "insert",
        { ...NEW, currency: "INR", daily_cap: 1000000, roas_floor: 2.5 },
      ],
    ]);
  });

  it("says what to leave out of the number, and keeps what was typed", async () => {
    const state = await actions.addAccount(
      {},
      form({ ...NEW, external_id: "act_123456789" }),
    );
    expect(state.fields?.external_id).toBe(
      'Leave out "act_" and enter only the digits: 123456789.',
    );
    expect(state.values?.external_id).toBe("act_123456789");
    const google = await actions.addAccount(
      {},
      form({ ...NEW, platform: "google", external_id: "123-456-7890" }),
    );
    expect(google.fields?.external_id).toContain("without dashes");
    expect(writes).toEqual([]);
  });

  it("refuses amounts that are none, and never sends 0", async () => {
    const state = await actions.addAccount(
      {},
      form({
        ...NEW,
        daily_cap: "0",
        monthly_budget: "-5",
        cpa_target: "1,2",
        roas_floor: "NaN",
        currency: "rupee",
      }),
    );
    expect(Object.keys(state.fields ?? {}).sort()).toEqual([
      "cpa_target",
      "currency",
      "daily_cap",
      "monthly_budget",
      "roas_floor",
    ]);
    expect(writes).toEqual([]);
  });

  it("puts the database's refusals in plain words, never its own text", async () => {
    result = {
      data: null,
      error: {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "ad_accounts_platform_external_id_key"',
      },
    };
    expect((await actions.addAccount({}, form(NEW))).error).toContain(
      "already entered",
    );
    result = {
      data: null,
      error: {
        code: "42501",
        message: "new row violates row-level security policy",
      },
    };
    expect((await actions.addAccount({}, form(NEW))).error).toBe(
      "You cannot make this change on this brand.",
    );
    result = {
      data: null,
      error: {
        code: "22023",
        message:
          "This account has been read, so its time zone is the platform's",
      },
    };
    expect(
      (
        await actions.saveDetails(
          {},
          form({ id: ID, seen: "[1,2,3,4]", ...NEW }),
        )
      ).error,
    ).toBe(
      "This account has been read, so its time zone is the one set at the platform.",
    );
    result = { data: null, error: { code: "XX000", message: "secret inside" } };
    expect((await actions.addAccount({}, form(NEW))).error).not.toContain(
      "secret",
    );
  });
});

describe("a save over a stored row", () => {
  const seen = JSON.stringify(["sales", null, 1000000, null, 2.5, null, null]);
  it("applies only while every field is the one shown", async () => {
    result = {
      data: [
        {
          objective: "sales",
          owner_id: null,
          daily_cap: 2000000,
          monthly_budget: null,
          roas_floor: 2.5,
          cpl_target: null,
          cpa_target: null,
        },
      ],
      error: null,
    };
    const state = await actions.saveLimits(
      {},
      form({
        id: ID,
        seen,
        objective: "sales",
        daily_cap: "20000",
        roas_floor: "2.5",
      }),
    );
    expect(filters.slice(0, 8)).toEqual([
      ["eq", "id", ID],
      ["eq", "objective", "sales"],
      ["is", "owner_id", null],
      ["eq", "daily_cap", 1000000],
      ["is", "monthly_budget", null],
      ["eq", "roas_floor", 2.5],
      ["is", "cpl_target", null],
      ["is", "cpa_target", null],
    ]);
    expect(state.stored?.version).toBe(
      '["sales",null,2000000,null,2.5,null,null]',
    );
  });

  it("changes nothing and says so when somebody else was first", async () => {
    result = { data: [], error: null };
    const state = await actions.saveLimits(
      {},
      form({ id: ID, seen, daily_cap: "20000" }),
    );
    expect(state.stale).toBe(true);
    expect(state.error).toContain("Nothing was changed");
  });

  it("refuses a form that is not ours", async () => {
    for (const bad of ["", "{}", "[1]", "null"])
      expect(
        (await actions.saveLimits({}, form({ id: ID, seen: bad }))).error,
      ).toBeTruthy();
    expect(writes).toEqual([]);
  });

  it("details: number, brand and time zone", async () => {
    await actions.saveDetails(
      {},
      form({
        id: ID,
        seen: JSON.stringify([BRAND, "meta", "1234", "Asia/Kolkata"]),
        ...NEW,
      }),
    );
    const patch = Object.fromEntries(
      Object.entries(NEW).filter(([name]) => name !== "currency"),
    );
    expect(writes).toEqual([["ad_accounts", "update", patch]]);
  });

  it("an ad's Studio item: set, taken off, and refused over somebody else's change", async () => {
    const ITEM = "e0000000-0000-4000-8000-000000000001";
    const seen = JSON.stringify([null]);
    result = { data: [{ studio_item_id: ITEM }], error: null };
    const state = await actions.saveStudioLink(
      {},
      form({ id: ID, seen, studio_item_id: ITEM }),
    );
    expect(state.saved).toBe(true);
    expect(state.stored?.version).toBe(JSON.stringify([ITEM]));
    expect(writes).toEqual([
      ["ad_creatives", "update", { studio_item_id: ITEM }],
    ]);
    // Only while the ad still has the item the form was opened with.
    expect(filters).toContainEqual(["is", "studio_item_id", null]);
    await actions.saveStudioLink(
      {},
      form({ id: ID, seen: JSON.stringify([ITEM]), studio_item_id: "" }),
    );
    expect(writes[1][2]).toEqual({ studio_item_id: null });
    expect(filters).toContainEqual(["eq", "studio_item_id", ITEM]);
    result = { data: [], error: null };
    expect(
      (
        await actions.saveStudioLink(
          {},
          form({ id: ID, seen, studio_item_id: ITEM }),
        )
      ).stale,
    ).toBe(true);
    const wrong = await actions.saveStudioLink(
      {},
      form({ id: ID, seen, studio_item_id: "x" }),
    );
    expect(wrong.fields).toHaveProperty("studio_item_id");
    expect(writes).toHaveLength(3);
  });

  it("campaign: the priority only from a form that has it", async () => {
    const version = JSON.stringify([null, false]);
    await actions.saveCampaign(
      {},
      form({ id: ID, seen: version, planned_launch_on: "2027-01-05" }),
    );
    await actions.saveCampaign(
      {},
      form({
        id: ID,
        seen: version,
        planned_launch_on: "",
        sets_priority: "1",
        priority: "on",
      }),
    );
    await actions.saveCampaign(
      {},
      form({
        id: ID,
        seen: version,
        planned_launch_on: "",
        sets_priority: "1",
      }),
    );
    expect(writes.map((w) => w[2])).toEqual([
      { planned_launch_on: "2027-01-05" },
      { planned_launch_on: null, priority: true },
      { planned_launch_on: null, priority: false },
    ]);
    expect(
      (
        await actions.saveCampaign(
          {},
          form({ id: ID, seen: version, planned_launch_on: "2027-02-31" }),
        )
      ).fields,
    ).toHaveProperty("planned_launch_on");
  });
});

describe("change log and tracking checks", () => {
  it("records a change in the person's own name", async () => {
    await actions.addChange(
      {},
      form({
        ad_account_id: ID,
        campaign_id: "",
        change: " Budget +10% ",
        reason: "ROAS held",
        expected_effect: "",
      }),
    );
    expect(writes).toEqual([
      [
        "ad_change_log",
        "insert",
        {
          ad_account_id: ID,
          campaign_id: null,
          change: "Budget +10%",
          reason: "ROAS held",
          expected_effect: null,
          changed_by: "me",
        },
      ],
    ]);
    const state = await actions.addChange(
      {},
      form({ ad_account_id: ID, change: " ", reason: "" }),
    );
    expect(state.fields).toEqual({
      change: "Say what was changed.",
      reason: "Say why.",
    });
  });

  it("somebody else's entry: only the result, over the version shown", async () => {
    await actions.saveChange(
      {},
      form({
        id: ID,
        seen: "v1",
        change: "Mine now",
        reason: "x",
        result: "Held",
      }),
    );
    expect(writes[0][2]).toEqual({ result: "Held" });
    expect(filters).toContainEqual(["eq", "updated_at", "v1"]);
    await actions.saveChange(
      {},
      form({
        id: ID,
        seen: "v1",
        mine: "1",
        change: "Budget",
        reason: "x",
        result: "",
      }),
    );
    expect(writes[1][2]).toEqual({
      campaign_id: null,
      change: "Budget",
      reason: "x",
      expected_effect: null,
      result: null,
    });
    result = { data: [], error: null };
    expect(
      (
        await actions.saveChange(
          {},
          form({ id: ID, seen: "v0", result: "Held" }),
        )
      ).stale,
    ).toBe(true);
  });

  it("a part not looked at stays empty, never broken", async () => {
    await actions.addCheck(
      {},
      form({
        ad_account_id: ID,
        checked_on: "2026-12-26",
        pixel_ok: "works",
        capi_ok: "broken",
        events_ok: "",
      }),
    );
    expect(writes[0][2]).toMatchObject({
      pixel_ok: true,
      capi_ok: false,
      events_ok: null,
      checked_by: "me",
    });
    const state = await actions.addCheck(
      {},
      form({ ad_account_id: ID, checked_on: "2026-12-26", pixel_ok: "" }),
    );
    expect(state.fields?.pixel_ok).toContain("at least one");
  });

  it("archives through the database's function", async () => {
    await actions.setAccountArchived({}, form({ id: ID, archived: "yes" }));
    await actions.setAccountArchived({}, form({ id: ID, archived: "no" }));
    expect(rpc.mock.calls).toEqual([
      ["set_ad_account_archived", { p_ad_account_id: ID, p_archived: true }],
      ["set_ad_account_archived", { p_ad_account_id: ID, p_archived: false }],
    ]);
  });
});

describe("asking Studio to replace an ad", () => {
  const ASK = { ad_creative_id: ID, brand_id: BRAND, due_on: "2999-01-08" };
  const PLACES = [
    { id: "studio-id", code: "studio" },
    { id: "ads-id", code: "performance_ads" },
  ];
  const as = (role: string, department: { id: string } | null) =>
    requireMe.mockResolvedValue({
      role,
      person: { id: "me" },
      department,
    } as never);

  it("files a handoff that names the ad, from the person's own department", async () => {
    result = { data: PLACES, error: null };
    as("account_manager", { id: "am-id" });
    expect(await actions.askStudio({}, form(ASK))).toMatchObject({
      saved: true,
    });
    expect(writes).toEqual([
      [
        "handoffs",
        "insert",
        {
          from_department_id: "am-id",
          to_department_id: "studio-id",
          brand_id: BRAND,
          ad_creative_id: ID,
          due_on: "2999-01-08",
          requested_by: "me",
          status: "requested",
        },
      ],
    ]);
    // A head of several departments asks in the name of Performance ads.
    writes.length = 0;
    as("founder", { id: "management-id" });
    await actions.askStudio({}, form(ASK));
    expect(writes[0][2].from_department_id).toBe("ads-id");
  });

  it("writes nothing without a day, for a day gone by, or without a department", async () => {
    result = { data: PLACES, error: null };
    as("team_lead", { id: "ads-id" });
    for (const due_on of ["", "2020-01-01", "soon"])
      expect(
        (await actions.askStudio({}, form({ ...ASK, due_on }))).fields?.due_on,
      ).toBeTruthy();
    as("team_lead", null);
    expect((await actions.askStudio({}, form(ASK))).error).toBeTruthy();
    expect(writes).toEqual([]);
  });

  it("Studio does not hand work to itself; a head of Studio's branch asks for Performance ads", async () => {
    result = { data: PLACES, error: null };
    as("team_lead", { id: "studio-id" });
    expect((await actions.askStudio({}, form(ASK))).error).toMatch(
      /nobody to hand this to/,
    );
    expect(writes).toEqual([]);
    expect(asksStudio("team_lead", "studio")).toBe(false);
    expect(asksStudio("team_lead", "performance_ads")).toBe(true);
    expect(asksStudio("operations_head", "studio")).toBe(true);
  });

  it("says that Studio was asked already, by whoever it was", async () => {
    as("team_lead", { id: "ads-id" });
    const found = { data: PLACES, error: null };
    const refused = {
      data: null,
      error: {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "handoffs_ad_creative_id_idx"',
      },
    };
    const answers = [found, refused];
    next = () => answers.shift()!;
    const said = await actions.askStudio({}, form(ASK));
    next = null;
    expect(said.error).toContain("already been asked");
  });
});
