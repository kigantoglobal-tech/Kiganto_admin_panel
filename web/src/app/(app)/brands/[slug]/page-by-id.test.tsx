import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loadBrand = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: vi.fn(async () => ({ role: "account_manager" })),
}));
vi.mock("../_lib/brand-data", () => ({
  loadBrand: (_me: unknown, ref: string) => loadBrand(ref),
  loadBrandHeader: vi.fn(async () => ({ alerts: [] })),
  mayEditBrand: vi.fn(async () => true),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/components/access/RequestAccessPanel", () => ({
  RequestAccessPanel: ({ reference }: { reference: string }) => (
    <p>No access to {reference}</p>
  ),
}));
vi.mock("../_components/BrandHeader", () => ({
  BrandHeader: () => null,
  BrandAlerts: () => null,
}));
vi.mock("../_components/BrandOverview", () => ({
  BrandOverview: ({ issueParam }: { issueParam?: string }) => (
    <p>Overview with issue {issueParam}</p>
  ),
}));
vi.mock("@/app/(app)/billing/_components/BrandBilling", () => ({
  showsBrandBilling: async () => false,
  BrandBilling: () => null,
}));
vi.mock("../_components/BrandHistory", () => ({ BrandHistory: () => null }));
vi.mock("../_components/BrandLinks", () => ({ BrandLinks: () => null }));
vi.mock("../_components/BrandWork", () => ({ BrandWork: () => null }));

import BrandPage from "./page";

const ID = "b0000000-0000-4000-8000-000000000001";
const open = (slug: string, query: Record<string, string | string[]> = {}) =>
  BrandPage({
    params: Promise.resolve({ slug }),
    searchParams: Promise.resolve(query),
  });

beforeEach(() => {
  loadBrand.mockReset().mockResolvedValue({
    id: ID,
    slug: "demo-foods",
    name: "Demo Foods",
    kind: "client",
  });
});
afterEach(cleanup);

describe("the brand page opened by id", () => {
  it("goes to the slug and keeps the whole query", async () => {
    await expect(
      open(ID, { issue: "i1", alert: "a1", x: ["1", "2"] }),
    ).rejects.toThrow("REDIRECT /brands/demo-foods?issue=i1&alert=a1&x=1&x=2");
    await expect(open(ID)).rejects.toThrow(/REDIRECT \/brands\/demo-foods$/);
  });

  it("gives an id the person may not open the panel of an unknown slug", async () => {
    loadBrand.mockResolvedValue(null);
    for (const ref of [ID, "no-such-brand"]) {
      render(await open(ref, { issue: "i1" }));
      screen.getByText(`No access to ${ref}`);
      cleanup();
    }
  });

  it("hands ?issue= to the overview", async () => {
    render(await open("demo-foods", { issue: "i1" }));
    screen.getByText("Overview with issue i1");
  });
});
