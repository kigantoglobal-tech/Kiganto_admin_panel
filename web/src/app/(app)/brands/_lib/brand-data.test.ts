import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";

// The loaders against a stand-in client: missing, hidden and failed are told
// apart (G-10). Fictional data (G-13).
const tables: Record<string, { data: unknown; error: unknown }> = {};
const answers: Record<string, unknown> = {};
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string) => ({ data: answers[name], error: null }),
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq", "in", "order", "limit"])
        query[step] = () => query;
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
  loadBrandHeader,
  loadBrands,
  loadContacts,
  loadHistory,
} = await import("./brand-data");
const me = meFor("account_manager");
const failed = { data: null, error: { code: "XX000" } };

beforeEach(() => {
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

  it("says services and alerts could not be loaded", async () => {
    tables.contract_services_public = failed;
    tables.alerts = failed;
    const header = await loadBrandHeader(me, "b");
    expect(header.services).toBeNull();
    expect(header.alerts).toBeNull();
  });
});

describe("the list", () => {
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
