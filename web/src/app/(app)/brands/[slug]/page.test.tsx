import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import BrandPage from "./page";

// R-1: the Billing tab is for who may read this brand's invoices, not for a role.
const mocks = vi.hoisted(() => ({
  requireMe: vi.fn(),
  loadBrand: vi.fn(),
  loadBrandHeader: vi.fn(),
  mayEditBrand: vi.fn(),
  loadCampaigns: vi.fn(),
  loadBoard: vi.fn(),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: mocks.requireMe }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("../_lib/brand-data", () => ({
  loadBrand: mocks.loadBrand,
  loadBrandHeader: mocks.loadBrandHeader,
  mayEditBrand: mocks.mayEditBrand,
}));
vi.mock("@/app/(app)/billing/_components/BrandBilling", async () => ({
  showsBrandBilling: (
    await vi.importActual<typeof import("@/app/(app)/billing/_lib/access")>(
      "@/app/(app)/billing/_lib/access",
    )
  ).showsBrandBilling,
  BrandBilling: () => <p>Billing panel</p>,
}));
vi.mock("@/app/(app)/agency/seo/_components/BrandSeo", () => ({
  BrandSeo: () => <p>SEO panel</p>,
}));
vi.mock("@/app/(app)/agency/influencers/_lib/data", () => ({
  LIST_LIMIT: 300,
  loadCampaigns: mocks.loadCampaigns,
}));
vi.mock("@/app/(app)/studio/_lib/data", () => ({
  BOARD_LIMIT: 300,
  DELIVERED_DAYS: 30,
  loadBoard: mocks.loadBoard,
}));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("../_components/BrandOverview", () => ({
  BrandOverview: ({ editLinks }: { editLinks?: boolean }) => (
    <p data-edit={String(editLinks)}>Overview panel</p>
  ),
}));
vi.mock("../_components/BrandHeader", () => ({
  BrandHeader: () => null,
  BrandAlerts: () => null,
}));
vi.mock("../_components/BrandHistory", () => ({ BrandHistory: () => null }));
vi.mock("./_components/ScopeTab", () => ({
  ScopeTab: ({ lineParam }: { lineParam?: string }) => (
    <p>Scope panel {lineParam}</p>
  ),
}));
vi.mock("../_components/BrandWork", () => ({ BrandWork: () => null }));
vi.mock("./_components/Competitors", () => ({
  CompetitorsTab: () => <p>Competitors panel</p>,
}));
vi.mock("./_components/Budget", () => ({
  BudgetTab: () => <p>Budget panel</p>,
}));
vi.mock("@/components/access/RequestAccessPanel", () => ({
  RequestAccessPanel: () => null,
}));

afterEach(cleanup);
beforeEach(() => {
  mocks.loadBrand.mockResolvedValue({
    id: "b1",
    slug: "demo-foods",
    name: "Demo Foods",
    kind: "client",
  });
  mocks.mayEditBrand.mockResolvedValue(false);
});

async function open(role: AppRole, contracts: [] | "hidden" | null) {
  mocks.requireMe.mockResolvedValue(meFor(role));
  mocks.loadBrandHeader.mockResolvedValue({
    services: [],
    contracts,
    alerts: [],
  });
  render(
    await BrandPage({
      params: Promise.resolve({ slug: "demo-foods" }),
      searchParams: Promise.resolve({ tab: "billing" }),
    }),
  );
}

describe("the Billing tab of a brand", () => {
  it("is hidden from a former Account Manager, and ?tab=billing opens Overview", async () => {
    await open("account_manager", "hidden");
    expect(screen.queryByRole("link", { name: "Billing" })).toBeNull();
    expect(screen.queryByText("Billing panel")).toBeNull();
    expect(screen.getByText("Overview panel")).toBeTruthy();
  });

  it.each([
    ["account_manager", []],
    ["finance", null], // the contracts did not load; they may read them
  ] as const)("is shown to %s who may read it", async (role, contracts) => {
    await open(role, contracts as [] | null);
    expect(screen.getByRole("link", { name: "Billing" })).toBeTruthy();
    expect(screen.getByText("Billing panel")).toBeTruthy();
  });

  it("is hidden from a role that does not read billing", async () => {
    await open("team_lead", []);
    expect(screen.queryByRole("link", { name: "Billing" })).toBeNull();
    expect(screen.getByText("Overview panel")).toBeTruthy();
  });
});

async function show(role: AppRole, query: Record<string, string>) {
  mocks.loadBrandHeader.mockResolvedValue({
    services: [],
    contracts: "hidden",
    alerts: [],
  });
  mocks.requireMe.mockResolvedValue(meFor(role));
  render(
    await BrandPage({
      params: Promise.resolve({ slug: "demo-foods" }),
      searchParams: Promise.resolve(query),
    }),
  );
}

describe("addresses from before the five tabs", () => {
  it("?line= opens the line under Services and scope", async () => {
    await show("employee", { line: "l1" });
    expect(screen.getByText("Scope panel l1")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Services and scope" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("?tab=links opens the form of Quick access on Overview", async () => {
    await show("account_manager", { tab: "links" });
    expect(screen.getByText("Overview panel")).toHaveAttribute(
      "data-edit",
      "true",
    );
    cleanup();
    await show("account_manager", {});
    expect(screen.getByText("Overview panel")).toHaveAttribute(
      "data-edit",
      "false",
    );
  });
});

describe("the SEO tab", () => {
  it("opens for who reads the agency's work, and is left out for Finance and Sales Ops", async () => {
    mocks.loadBrandHeader.mockResolvedValue({
      services: [],
      contracts: "hidden",
      alerts: [],
    });
    const page = async (role: AppRole) => {
      mocks.requireMe.mockResolvedValue(meFor(role));
      render(
        await BrandPage({
          params: Promise.resolve({ slug: "demo-foods" }),
          searchParams: Promise.resolve({ tab: "seo" }),
        }),
      );
    };
    await page("account_manager");
    expect(screen.getByText("SEO panel")).toBeVisible();
    for (const role of ["finance", "sales_ops"] as const) {
      cleanup();
      await page(role);
      expect(screen.queryByText("SEO panel")).toBeNull();
      expect(screen.queryByRole("link", { name: "SEO" })).toBeNull();
      expect(screen.getByText("Overview panel")).toBeVisible();
    }
  });
});

describe("the Influencers and Studio tabs (S-13)", () => {
  const open = (role: AppRole, tab: string) => show(role, { tab });

  it("are there for who reads these records, and left out for the others", async () => {
    for (const role of ["account_manager", "team_lead", "founder"] as const) {
      await open(role, "scope");
      expect(screen.getByRole("link", { name: "Influencers" })).toBeTruthy();
      expect(screen.getByRole("link", { name: "Studio" })).toBeTruthy();
      cleanup();
    }
    for (const role of ["finance", "sales_ops"] as const) {
      await open(role, "studio");
      expect(screen.queryByRole("link", { name: "Influencers" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Studio" })).toBeNull();
      expect(screen.getByText("Overview panel")).toBeTruthy();
      cleanup();
    }
    expect(mocks.loadBoard).not.toHaveBeenCalled();
  });

  it("show this brand's rows only, with a link to the list and nothing to change", async () => {
    const { BrandInfluencers } =
      await import("../_components/BrandInfluencers");
    const { BrandStudio } = await import("../_components/BrandStudio");
    const brand = { id: "b1", name: "Demo Foods" };
    mocks.requireMe.mockResolvedValue(meFor("account_manager"));
    mocks.loadCampaigns.mockResolvedValue([]);
    mocks.loadBoard.mockResolvedValue([]);
    render(await BrandInfluencers({ brand }));
    render(await BrandStudio({ brand }));
    expect(mocks.loadCampaigns).toHaveBeenCalledWith(null, "b1");
    expect(mocks.loadBoard.mock.calls[0][0]).toMatchObject({ brand: "b1" });
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual([
      "/agency/influencers?tab=campaigns&brand=b1",
      "/studio?brand=b1",
    ]);
    expect(screen.getByText("No influencer campaigns yet")).toBeTruthy();
    expect(screen.getByText("No studio work now")).toBeTruthy();
    cleanup();
    mocks.loadCampaigns.mockResolvedValue(null);
    mocks.loadBoard.mockResolvedValue(null);
    render(await BrandInfluencers({ brand }));
    render(await BrandStudio({ brand }));
    expect(screen.getAllByText(/could not be loaded/)).toHaveLength(2);
  });
});
