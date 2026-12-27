import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { ENUM_VALUES } from "@/lib/enums";
import BrandsPage from "./page";

const mocks = vi.hoisted(() => ({
  requireMe: vi.fn(),
  loadBrands: vi.fn(),
  loadAccountManagers: vi.fn(),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: mocks.requireMe }));
vi.mock("./_lib/brand-data", () => ({
  BRAND_LIMIT: 500,
  loadBrands: mocks.loadBrands,
  loadAccountManagers: mocks.loadAccountManagers,
}));
vi.mock("./actions", () => ({ createBrand: vi.fn() }));
vi.mock("../tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("./_components/BrandList", () => ({ BrandList: () => null }));
vi.mock("@/components/threads/PageRemarksBar", () => ({
  PageRemarksBar: () => null,
}));

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadBrands.mockResolvedValue({ brands: [], cut: false });
  mocks.loadAccountManagers.mockResolvedValue([{ id: "p8", label: "Harish" }]);
});

describe("Add a brand", () => {
  it.each(ENUM_VALUES.app_role)(
    "is offered to the Founder, Business Head and Head of Sales only: %s",
    async (role) => {
      mocks.requireMe.mockResolvedValue(meFor(role));
      render(await BrandsPage({}));
      const may = ["founder", "business_head", "sales_head"].includes(role);
      expect(Boolean(screen.queryByText("Add a brand"))).toBe(may);
      expect(mocks.loadAccountManagers).toHaveBeenCalledTimes(may ? 1 : 0);
    },
  );

  it("says why it is missing when the Account Managers did not load", async () => {
    mocks.requireMe.mockResolvedValue(meFor("founder"));
    mocks.loadAccountManagers.mockResolvedValue(null);
    render(await BrandsPage({}));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "no brand can be added",
    );
    expect(screen.queryByText("Add a brand")).not.toBeInTheDocument();
  });
});

describe("?view=mine (Get started: the brands handed to you)", () => {
  const open = async (role: "account_manager" | "team_lead", view?: string) => {
    mocks.requireMe.mockResolvedValue(meFor(role));
    render(
      await BrandsPage({ searchParams: Promise.resolve(view ? { view } : {}) }),
    );
  };

  it("an Account Manager sees their own brands, and the way back to all", async () => {
    await open("account_manager", "mine");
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
    await open("team_lead", "mine");
    expect(mocks.loadBrands).toHaveBeenLastCalledWith(expect.anything(), false);
    expect(screen.queryByRole("link", { name: "Brands I manage" })).toBeNull();
  });
});
