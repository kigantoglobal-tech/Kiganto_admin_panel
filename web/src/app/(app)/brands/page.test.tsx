import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { brand } from "@/components/home/testing";
import { meFor } from "@/components/layout/testing";
import { ENUM_VALUES } from "@/lib/enums";
import BrandsPage from "./page";

const mocks = vi.hoisted(() => ({
  requireMe: vi.fn(),
  loadBrands: vi.fn(),
  loadAccountManagers: vi.fn(),
  loadCards: vi.fn(),
  loadCommerce: vi.fn(),
  loadPitches: vi.fn(),
  loadBillingRules: vi.fn(),
  loadBrandRequests: vi.fn(),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: mocks.requireMe }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("./_lib/brand-data", () => ({
  BRAND_LIMIT: 500,
  loadBrands: mocks.loadBrands,
  loadAccountManagers: mocks.loadAccountManagers,
}));
vi.mock("./_lib/list-data", async (original) => ({
  ...(await original<object>()),
  loadCards: mocks.loadCards,
  loadCommerce: mocks.loadCommerce,
  loadPitches: mocks.loadPitches,
  loadBillingRules: mocks.loadBillingRules,
  loadBrandRequests: mocks.loadBrandRequests,
}));
vi.mock("./actions", () => ({ createBrand: vi.fn() }));
vi.mock("./pitch-actions", () => ({}));
vi.mock("../admin/settings/actions", () => ({}));
vi.mock("../billing/actions", () => ({}));
vi.mock("@/components/access/actions", () => ({}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("../tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: () => null,
}));
vi.mock("@/components/layout/PageBar", () => ({ PageBar: () => null }));

const ME = meFor("founder").person.id;
const list = (id: string, name: string) => ({
  id,
  slug: id,
  name,
  kind: "client",
  status: "active",
  health: null,
  health_updated_at: null,
  manager: "Harish T.",
  services: ["Chatbots"],
  delivery: "none",
});

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadBrands.mockResolvedValue({
    brands: [list("alpha", "Alpha"), list("beta", "Beta")],
    cut: false,
  });
  mocks.loadCards.mockResolvedValue([
    brand({ id: "beta", slug: "beta", name: "Beta", account_manager_id: ME }),
    brand({ id: "alpha", slug: "alpha", name: "Alpha" }),
  ]);
  mocks.loadAccountManagers.mockResolvedValue([{ id: "p8", label: "Harish" }]);
  mocks.loadCommerce.mockResolvedValue({
    services: [],
    lines: [],
    contracts: [],
    today: "2026-12-28",
  });
  mocks.loadPitches.mockResolvedValue([]);
  mocks.loadBillingRules.mockResolvedValue({
    min_monthly_per_category_paise: 3_500_000,
    min_per_deed_paise: 10_000_000,
  });
  mocks.loadBrandRequests.mockResolvedValue([]);
});

const open = async (
  role: (typeof ENUM_VALUES.app_role)[number],
  query: Record<string, string> = {},
) => {
  mocks.requireMe.mockResolvedValue(meFor(role));
  render(await BrandsPage({ searchParams: Promise.resolve(query) }));
};

describe("Add a brand", () => {
  it.each(ENUM_VALUES.app_role)(
    "is offered to the Founder, Business Head and Head of Sales only: %s",
    async (role) => {
      const may = ["founder", "business_head", "sales_head"].includes(role);
      await open(role);
      expect(Boolean(screen.queryByRole("link", { name: "Add a brand" }))).toBe(
        may,
      );
      cleanup();
      // By its address too.
      await open(role, { add: "1" });
      expect(Boolean(screen.queryByRole("form", { name: "Add a brand" }))).toBe(
        may,
      );
      expect(mocks.loadAccountManagers).toHaveBeenCalledTimes(may ? 1 : 0);
    },
  );

  it("says why it is missing when the Account Managers did not load", async () => {
    mocks.loadAccountManagers.mockResolvedValue(null);
    await open("founder", { add: "1" });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "no brand can be added",
    );
    expect(screen.queryByRole("form", { name: "Add a brand" })).toBeNull();
  });
});

describe("?view=mine (Get started: the brands handed to you)", () => {
  it("an Account Manager sees their own brands, and the way back to all", async () => {
    await open("account_manager", { view: "mine" });
    expect(mocks.loadBrands).toHaveBeenCalledWith(expect.anything(), true);
    expect(
      screen.getByRole("link", { name: "Brands I manage" }),
    ).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("link", { name: "All I can see" })).toHaveAttribute(
      "href",
      "/brands",
    );
  });

  it("without it, and for who manages none, the list is whole", async () => {
    await open("account_manager");
    expect(mocks.loadBrands).toHaveBeenLastCalledWith(expect.anything(), false);
    cleanup();
    await open("team_lead", { view: "mine" });
    expect(mocks.loadBrands).toHaveBeenLastCalledWith(expect.anything(), false);
    expect(screen.queryByRole("link", { name: "Brands I manage" })).toBeNull();
  });
});

describe("who sees which block (docs/04 §3)", () => {
  it.each(ENUM_VALUES.app_role)("%s", async (role) => {
    if (role === "sales_ops") mocks.loadPitches.mockResolvedValue("hidden");
    await open(role);
    const has = (name: string) =>
      Boolean(screen.queryByRole("heading", { name }));
    const commercial = [
      "founder",
      "business_head",
      "sales_head",
      "account_manager",
      "finance",
    ].includes(role);
    expect(has("Service catalogue")).toBe(true);
    expect(has("Cross-sell matrix")).toBe(commercial || role === "sales_ops");
    expect(has("Billing rules")).toBe(commercial || role === "sales_ops");
    expect(has("Pitch log")).toBe(commercial);
    expect(has("Request access to a brand")).toBe(role === "employee");
    expect(Boolean(screen.queryByRole("button", { name: "Save rules" }))).toBe(
      role === "founder" || role === "business_head",
    );
  });

  it("an Account Manager's matrix has only the brands they manage", async () => {
    await open("account_manager");
    const matrix = screen.getByRole("table", {
      name: "Brands and what they buy",
    });
    expect(matrix).toHaveTextContent("Beta");
    expect(matrix).not.toHaveTextContent("Alpha");
  });
});

it("the cards stand in the order of the homes, and a search looks in name, sector and services", async () => {
  await open("team_lead");
  expect(
    [...document.querySelectorAll<HTMLElement>("[data-brand-row]")].map(
      (row) => row.dataset.brandRow,
    ),
  ).toEqual(["beta", "alpha"]);
  const search = screen.getByRole("searchbox", { name: "Search brands" });
  const found = (text: string) => {
    fireEvent.change(search, { target: { value: text } });
    return document.querySelectorAll("[data-brand-row]").length;
  };
  expect(found("alph")).toBe(1);
  expect(found("SKINCARE")).toBe(2);
  expect(found("chatbots")).toBe(2);
  expect(found("nothing like it")).toBe(0);
  expect(screen.getByText("No brand matches the search.")).toBeVisible();
});

it("cards that could not be read are an error, not an empty list", async () => {
  mocks.loadCards.mockResolvedValue(null);
  await open("team_lead");
  expect(screen.getByText("The brand cards could not be loaded")).toBeVisible();
  expect(screen.queryByText("No brands to show")).toBeNull();
});
