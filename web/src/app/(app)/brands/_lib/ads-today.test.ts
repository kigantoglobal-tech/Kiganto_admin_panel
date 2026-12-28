import { describe, expect, it, vi } from "vitest";
import type { Row, Sums } from "@/app/(app)/agency/ads/_lib/model";
import { adsToday } from "./ads-today";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));

// Fictional (G-13).
const row = (
  id: string,
  account: Partial<Row["account"]> = {},
  state: Partial<NonNullable<Row["state"]>> = {},
): Row =>
  ({
    account: {
      id,
      platform: "meta",
      currency: "INR",
      objective: "sales",
      daily_cap: 100_000,
      archived_at: null,
      ...account,
    },
    state: {
      fresh: true,
      spend_today: 50_000,
      spend_at: "2026-12-28T05:00:00Z",
      cap_state: null,
      ...state,
    },
    total: null,
  }) as Row;
const sums = (over: Partial<Sums> = {}): Sums => ({
  spend: 50_000,
  impressions: 1000,
  clicks: 100,
  results: 10,
  leads: 0,
  purchases: 10,
  revenue: 150_000,
  ...over,
});

describe("ads today", () => {
  it("keeps Meta and Google apart, and divides sums by sums", () => {
    const today = adsToday(
      [
        row("a"),
        row("b", { daily_cap: 300_000 }),
        row("g", { platform: "google" }),
      ],
      new Map([
        ["a", sums()],
        ["b", sums({ spend: 150_000, results: 30, revenue: 150_000 })],
        ["g", sums({ results: 4 })],
      ]),
    );
    expect(today).toMatchObject({ spend: 150_000, capPct: 30, notRead: [] });
    expect(today?.platforms).toEqual([
      {
        platform: "meta",
        results: 40,
        cost: 5_000,
        roas: 150,
        why: null,
        whyRoas: null,
      },
      {
        platform: "google",
        results: 4,
        cost: 12_500,
        roas: 300,
        why: null,
        whyRoas: null,
      },
    ]);
  });

  it("99.6% of the cap is not yet the cap, as on the ads board", () => {
    const today = adsToday(
      [row("a", { daily_cap: 100_000 }, { spend_today: 99_600 })],
      null,
    );
    expect(today?.capPct).toBe(99);
  });

  it("never counts an account that was not read as 0", () => {
    const today = adsToday(
      [
        row("a"),
        row("b", { name: "Second" }, { fresh: false, spend_today: null }),
      ],
      new Map([["a", sums()]]),
    );
    expect(today).toMatchObject({ spend: 50_000, notRead: ["Second"] });
    // Half of the results would look like all of them.
    expect(today?.platforms[0]).toMatchObject({
      results: null,
      roas: null,
      why: "not_read",
      whyRoas: "not_read",
    });
    expect(
      adsToday([row("b", {}, { fresh: false, spend_today: null })], new Map()),
    ).toMatchObject({ spend: null, capPct: null });
    // A page that could not load is not an account that was not read.
    expect(adsToday([row("a")], null)?.platforms[0]).toMatchObject({
      results: null,
      why: "failed",
      whyRoas: "failed",
    });
    expect(adsToday([{ ...row("a"), state: null }], new Map())?.failed).toBe(
      true,
    );
  });

  it("knows that an account read with no spend had no result", () => {
    expect(
      adsToday([row("a", {}, { spend_today: 0 })], new Map())?.platforms[0],
    ).toMatchObject({ results: 0, cost: null, whyRoas: "no_spend" });
  });

  it("compares with the caps there are, and leaves other currencies and archived ones out", () => {
    const today = adsToday(
      [
        row("a", {}, { cap_state: "near", spend_today: 90_000 }),
        row("b", { daily_cap: null }),
        row("d", { currency: "USD" }),
        row("x", { archived_at: "2026-01-01" }),
      ],
      new Map(),
    );
    expect(today).toMatchObject({
      spend: 140_000,
      capPct: 90,
      cap: 100_000,
      noCap: 1,
      capState: "near",
      otherCurrency: 1,
    });
    expect(
      adsToday([row("x", { archived_at: "2026-01-01" })], null),
    ).toBeNull();
  });
});
