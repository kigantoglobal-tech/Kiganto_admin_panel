import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { BrandRecord } from "../_lib/brand-data";
import { BrandOverview } from "./BrandOverview";

const loadAccountManagers = vi.hoisted(() => vi.fn());
vi.mock("../_lib/brand-data", () => ({
  loadAccountManagers,
  loadContacts: async () => ({ contacts: [], seesDetails: true }),
  loadMembers: async () => [],
  loadPeopleOptions: async () => [],
}));
vi.mock("../actions", () => ({
  addMember: vi.fn(),
  endMember: vi.fn(),
  reviewHealth: vi.fn(),
  saveBrand: vi.fn(),
  saveContact: vi.fn(),
  saveLink: vi.fn(),
  setContactArchived: vi.fn(),
  setLinkArchived: vi.fn(),
  createBrand: vi.fn(),
}));
// It loads its own rows (P2-T07) and has its own tests.
vi.mock("./AccountReviews", () => ({ AccountReviews: () => null }));
vi.mock("../[slug]/_components/Issues", () => ({ IssuesSection: () => null }));
vi.mock("../[slug]/_components/Deliverables", () => ({
  DeliverablesSection: () => null,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

// Fictional (G-13).
const BRAND: BrandRecord = {
  id: "b1",
  slug: "demo-foods",
  name: "Demo Foods",
  kind: "client",
  status: "active",
  health: null,
  health_reason: null,
  health_updated_at: null,
  industry: null,
  city: null,
  website: null,
  client_since: null,
  next_review_on: null,
  drive_folder_url: null,
  notes: null,
  manager: "Harish T.",
  account_manager_id: "p8",
  updated_at: "v1",
};

afterEach(cleanup);
beforeEach(() => {
  loadAccountManagers.mockReset();
  loadAccountManagers.mockResolvedValue([{ id: "p8", label: "Harish T." }]);
});

describe("Edit the brand (review L-8)", () => {
  it.each([
    ["founder", true],
    ["business_head", true],
    ["sales_head", true],
    ["account_manager", false],
  ] as const)("as %s: sets the Account Manager: %s", async (role, sets) => {
    render(
      await BrandOverview({ me: meFor(role), brand: BRAND, mayEdit: true }),
    );
    expect(screen.getByLabelText("Brand name")).toHaveValue("Demo Foods");
    expect(Boolean(screen.queryByLabelText("Account Manager"))).toBe(sets);
    expect(loadAccountManagers).toHaveBeenCalledTimes(sets ? 1 : 0);
  });

  it("is not offered to someone who may not edit the brand", async () => {
    render(
      await BrandOverview({
        me: meFor("employee"),
        brand: BRAND,
        mayEdit: false,
      }),
    );
    expect(screen.queryByText("Edit the brand")).not.toBeInTheDocument();
  });
});
