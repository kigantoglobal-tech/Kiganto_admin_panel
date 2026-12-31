import { beforeEach, describe, expect, it, vi } from "vitest";
import { brand } from "@/components/home/testing";
import { meFor } from "@/components/layout/testing";
import type { BrandListRow } from "./brand-data";

const { loadBrandCards } = vi.hoisted(() => ({ loadBrandCards: vi.fn() }));
vi.mock("@/components/home/data", async (original) => ({
  ...(await original<object>()),
  loadBrandCards,
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));

const asked: string[] = [];
const steps: unknown[][] = [];
let tables: Record<string, unknown[] | null>;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      asked.push(table);
      const query: Record<string, unknown> = {};
      for (const step of ["select", "order", "in", "not", "range", "eq", "is"])
        query[step] = (...args: unknown[]) => {
          steps.push([table, step, ...args]);
          return query;
        };
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(
          tables[table]
            ? { data: tables[table], error: null }
            : { data: null, error: { code: "x" } },
        ).then(resolve);
      return query;
    },
  }),
}));

const { buyersOf, loadCards, loadCommerce, loadPitches } =
  await import("./list-data");

const row = (id: string, status: BrandListRow["status"]): BrandListRow => ({
  id,
  slug: id,
  name: id,
  kind: "client",
  status,
  health: null,
  health_updated_at: null,
  manager: "Harish T.",
  services: [],
  delivery: "none",
});
const me = meFor("founder");

beforeEach(() => {
  asked.length = 0;
  steps.length = 0;
  tables = { brand_links: [], brands: [], services: [] };
  loadBrandCards.mockReset();
});

describe("the cards of the list", () => {
  it("asks by id for those past the first 200, and builds one for a brand that has left", async () => {
    tables.brands = [
      {
        id: "gone",
        industry: "Travel",
        account_manager_id: "am",
        sector: null,
        links: [],
      },
    ];
    loadBrandCards
      .mockResolvedValueOnce({ total: 201, rows: [brand({ id: "b1" })] })
      .mockResolvedValueOnce({ total: 1, rows: [brand({ id: "b2" })] });
    const cards = await loadCards(me, [
      row("b1", "active"),
      row("b2", "active"),
      row("gone", "churned"),
    ]);
    expect(cards?.map((c) => c.id)).toEqual(["b1", "b2", "gone"]);
    expect(loadBrandCards.mock.calls[1][0].brandIds).toEqual(["b2"]);
    expect(cards?.[2]).toMatchObject({ category: "Travel", ads: null });
    // One that was taken away is no button.
    expect(steps).toContainEqual(["brands", "is", "links.archived_at", null]);
  });

  it("reads no links of its own: the function leaves out the archived ones", async () => {
    loadBrandCards.mockResolvedValue({ total: 1, rows: [brand()] });
    const cards = await loadCards(me, [row("b1", "active")]);
    expect(cards?.[0].links).toHaveLength(3);
    expect(asked).toEqual([]);
  });

  it("is null when a read fails, never a shorter list", async () => {
    loadBrandCards
      .mockResolvedValueOnce({ total: 2, rows: [brand({ id: "b1" })] })
      .mockResolvedValueOnce(null);
    expect(
      await loadCards(me, [row("b1", "active"), row("b2", "active")]),
    ).toBeNull();
  });
});

describe("contracts and pitches", () => {
  it("are asked for only by the roles that read them", async () => {
    await loadCommerce(meFor("sales_ops"));
    await loadPitches(meFor("sales_ops"));
    await loadPitches(meFor("employee"));
    expect(asked).toEqual(["services"]);
    asked.length = 0;
    await loadCommerce(meFor("employee"));
    expect(asked).toEqual(["services", "contract_services_public"]);
  });

  it("a count that could not be read is not 0, and a hidden one says so", async () => {
    const failed = await loadCommerce(me);
    expect(buyersOf(failed!, [])).toBeNull();
    const hidden = await loadCommerce(meFor("sales_ops"));
    expect(buyersOf(hidden!, [])).toBe("hidden");
  });
});
