import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";

// The loaders against a stand-in client: missing, hidden and failed are told
// apart (G-10). Fictional data (G-13).
const tables: Record<string, { data: unknown; error: unknown }> = {};
const answers: Record<string, unknown> = {};
const filters: unknown[][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string) =>
      tables[name] ?? { data: answers[name], error: null },
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const step of [
        "select",
        "eq",
        "neq",
        "in",
        "is",
        "or",
        "order",
        "limit",
        "range",
      ])
        query[step] = (...args: unknown[]) => {
          filters.push([table, step, ...args]);
          return query;
        };
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(tables[table] ?? { data: [], error: null }).then(
          resolve,
        );
      return query;
    },
  }),
}));

const {
  HISTORY_LIMIT,
  liveServices,
  loadAccountManagers,
  loadBrandHeader,
  loadBrands,
  loadContacts,
  loadHistory,
  loadLinks,
  loadTeamChoices,
} = await import("./brand-data");
const me = meFor("account_manager");
const failed = { data: null, error: { code: "XX000" } };

beforeEach(() => {
  filters.length = 0;
  for (const key of Object.keys(tables)) delete tables[key];
  for (const key of Object.keys(answers)) delete answers[key];
});

describe("liveServices", () => {
  const row = (
    service_name: string,
    end_on: string | null,
    contract_id = "c",
  ) => ({
    brand_id: "b",
    contract_id,
    service_name,
    end_on,
  });
  it("names each running service once; ended lines and closed contracts are out", () => {
    expect(
      liveServices(
        [
          row("Social media", null),
          row("Social media", "2026-12-31"),
          row("SEO", "2026-03-09"),
          row("Ads", null, "closed"),
          row("Content", "2026-03-10"),
        ],
        "2026-03-10",
        new Set(["closed"]),
      ),
    ).toEqual(["Content", "Social media"]);
  });
});

describe("the header", () => {
  it("says contracts are hidden, not missing, to someone who does not see fees", async () => {
    answers.can_see_brand_fees = false;
    expect((await loadBrandHeader(me, "b")).contracts).toBe("hidden");
    answers.can_see_brand_fees = true;
    expect((await loadBrandHeader(me, "b")).contracts).toEqual([]);
    tables.contracts_public = failed;
    expect((await loadBrandHeader(me, "b")).contracts).toBeNull();
  });

  it("works the fee out from the contract and its lines, only for who sees fees", async () => {
    tables.contracts_public = {
      data: [
        {
          id: "c",
          brand_id: "b",
          status: "active",
          start_on: "2026-01-01",
          end_on: null,
          renewal_on: null,
          monthly_fee: 5000000,
          one_time_fee: null,
        },
      ],
      error: null,
    };
    tables.contract_services_public = {
      data: [
        {
          contract_id: "c",
          brand_id: "b",
          service_id: "s",
          service_name: "SEO",
          service_code: "seo",
          start_on: null,
          end_on: null,
          monthly_fee: null,
          one_time_fee: null,
        },
      ],
      error: null,
    };
    tables.services = {
      data: [
        {
          id: "s",
          code: "seo",
          name: "SEO",
          department: { id: "d", code: "seo" },
          unit: { code: "agency" },
        },
      ],
      error: null,
    };
    answers.can_see_brand_fees = true;
    expect((await loadBrandHeader(me, "b")).facts?.fees).toEqual({
      monthly: 5000000,
      missing: 0,
      units: { agency: 5000000 },
    });
    answers.can_see_brand_fees = false;
    expect((await loadBrandHeader(me, "b")).facts).toBeNull();
  });

  it("says services and alerts could not be loaded", async () => {
    tables.contract_services_public = failed;
    tables.alerts = failed;
    const header = await loadBrandHeader(me, "b");
    expect(header.services).toBeNull();
    expect(header.alerts).toBeNull();
  });
});

describe("the list", () => {
  it("only the person's own brands when asked", async () => {
    await loadBrands(me);
    expect(filters.flat(3)).not.toContain("account_manager_id");
    await loadBrands(me, true);
    expect(filters.flat(3)).toEqual(
      expect.arrayContaining(["account_manager_id", me.person.id]),
    );
  });

  it.each(["contract_services_public", "contracts_public"])(
    "says services could not be loaded when %s fails, not that there are none",
    async (table) => {
      tables.brands = { data: [{ id: "b", name: "Demo" }], error: null };
      expect((await loadBrands(me))?.brands[0].services).toEqual([]);
      tables[table] = failed;
      expect((await loadBrands(me))?.brands[0].services).toBeNull();
      expect((await loadBrandHeader(me, "b")).services).toBeNull();
    },
  );

  it("brings this month's delivery of each brand in one call; none, failed and hidden are told apart", async () => {
    tables.brands = {
      data: [
        { id: "b", name: "Demo" },
        { id: "c", name: "Other" },
      ],
      error: null,
    };
    const lines = { behind: 1, open: 0, done: 2, not_counted: 0 };
    answers.brands_delivery = [{ brand_id: "b", ...lines }];
    const delivery = async (who = me) =>
      (await loadBrands(who))?.brands.map((b) => b.delivery);
    expect(await delivery()).toEqual([lines, "none"]);
    expect(await delivery(meFor("sales_ops"))).toEqual(["hidden", "hidden"]);
    tables.brands_delivery = failed;
    expect(await delivery()).toEqual([null, null]);
  });
});

describe("contacts", () => {
  it("says whether email and phone are shown to this person", async () => {
    answers.can_see_brand_contacts = true;
    expect((await loadContacts(me, "b"))?.seesDetails).toBe(true);
    answers.can_see_brand_contacts = false;
    expect((await loadContacts(me, "b"))?.seesDetails).toBe(false);
    tables.brand_contacts_public = failed;
    expect(await loadContacts(me, "b")).toBeNull();
  });

  it("leaves archived contacts and links out of the lists", async () => {
    await loadContacts(me, "b");
    await loadLinks(me, "b");
    for (const table of ["brand_contacts_public", "brand_links"])
      expect(filters).toContainEqual([table, "is", "archived_at", null]);
  });
});

describe("the Account Managers to choose from", () => {
  it("are people with that role who still work here", async () => {
    tables.people = {
      data: [{ id: "p8", full_name: "Harish Test", display_name: "Harish T." }],
      error: null,
    };
    expect(await loadAccountManagers(me)).toEqual([
      { id: "p8", label: "Harish T." },
    ]);
    expect(filters).toContainEqual(["people", "eq", "role", "account_manager"]);
    expect(filters).toContainEqual([
      "people",
      "neq",
      "employment_status",
      "exited",
    ]);
    expect(filters).toContainEqual([
      "people",
      "or",
      expect.stringMatching(
        /^exit_on\.is\.null,exit_on\.gte\.\d{4}-\d{2}-\d{2}$/,
      ),
    ]);
    tables.people = failed;
    expect(await loadAccountManagers(me)).toBeNull();
  });
});

describe("whom one may put on a brand", () => {
  it("is what the database answers, and null when it does not", async () => {
    answers.brand_team_choices = { people: ["p1"], members: ["m1", "m2"] };
    expect(await loadTeamChoices(me, "b1")).toEqual({
      people: new Set(["p1"]),
      members: new Set(["m1", "m2"]),
    });
    tables.brand_team_choices = failed;
    expect(await loadTeamChoices(me, "b1")).toBeNull();
  });
});

describe("the history", () => {
  const brand = { id: "b", slug: "demo-foods" };
  it("names what failed and keeps the rest", async () => {
    tables.sows = failed;
    tables.brand_members = {
      data: [
        {
          id: "m",
          role_on_brand: "executor",
          from_date: "2026-01-01",
          to_date: null,
          person: null,
        },
      ],
      error: null,
    };
    const history = await loadHistory(me, brand);
    expect(history.failed).toEqual(["sows"]);
    expect(history.events).toHaveLength(1);
    expect(history.cut).toBe(false);
  });

  it("takes the brand's own changes from the database, and says when that failed", async () => {
    answers.brand_changes = [
      {
        at: "2026-01-01T05:00:00Z",
        what: "health",
        who: "Harish T.",
        old_value: "green",
        new_value: "amber",
        detail: "Late approvals",
        record_id: null,
        still_archived: false,
      },
    ];
    expect((await loadHistory(me, brand)).events[0]).toMatchObject({
      kind: "health",
      text: "Health changed from green to amber",
    });
    tables.brand_changes = failed;
    expect((await loadHistory(me, brand)).failed).toEqual(["changes"]);
  });

  it("says when there is more than it read", async () => {
    tables.brand_members = {
      data: Array.from({ length: HISTORY_LIMIT + 1 }, (_, i) => ({
        id: `m${i}`,
        role_on_brand: "executor",
        from_date: "2026-01-01",
        to_date: null,
        person: null,
      })),
      error: null,
    };
    const history = await loadHistory(me, brand);
    expect(history.cut).toBe(true);
    expect(history.events).toHaveLength(HISTORY_LIMIT);
  });
});
