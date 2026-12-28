import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { BrandRecord } from "../_lib/brand-data";
import { BrandOverview } from "./BrandOverview";

const loadAccountManagers = vi.hoisted(() => vi.fn());
const loadTeamChoices = vi.hoisted(() => vi.fn());
vi.mock("../_lib/brand-data", () => ({
  loadAccountManagers,
  loadContacts: async () => ({ contacts: [], seesDetails: true }),
  loadMembers: async () =>
    [
      ["m1", "Ravi S."],
      ["m2", "Sales Person"],
    ].map(([id, person]) => ({
      id,
      person,
      role: "executor",
      department: "Studio",
      from_date: "2026-01-01",
      to_date: null,
    })),
  loadPeopleOptions: async () => [
    { id: "p1", label: "Tara T." },
    { id: "p2", label: "Uma U." },
  ],
  loadTeamChoices,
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
  loadTeamChoices.mockReset();
  loadTeamChoices.mockResolvedValue({
    people: new Set(["p1"]),
    members: new Set(["m1"]),
  });
});

describe("People on this brand (docs/04 §3 note 4)", () => {
  const show = async (role: Parameters<typeof meFor>[0], mayEdit = false) =>
    render(await BrandOverview({ me: meFor(role), brand: BRAND, mayEdit }));
  const offered = () =>
    screen.getAllByRole("option").map((option) => option.textContent);

  it("offers the Operations Head only what the database allows, and no change of the brand", async () => {
    await show("operations_head");
    expect(loadTeamChoices).toHaveBeenCalledWith(expect.anything(), "b1");
    expect(offered()).toContain("Tara T.");
    expect(offered()).not.toContain("Uma U.");
    expect(screen.getByText("End Ravi S.")).toBeInTheDocument();
    expect(screen.getByText("Sales Person")).toBeInTheDocument();
    expect(screen.queryByText("End Sales Person")).not.toBeInTheDocument();
    for (const words of ["Edit the brand", "Review health", "Add a contact"])
      expect(screen.queryByText(words)).not.toBeInTheDocument();
  });

  it("says so when there is nobody to add, and offers no change of anybody", async () => {
    loadTeamChoices.mockResolvedValue({
      people: new Set(),
      members: new Set(),
    });
    await show("operations_head");
    expect(screen.getByText(/nobody you can add/)).toBeInTheDocument();
    expect(screen.queryByText("Add a person")).not.toBeInTheDocument();
    expect(screen.queryByText("Change")).not.toBeInTheDocument();
  });

  it("offers nothing when the answer could not be loaded", async () => {
    loadTeamChoices.mockResolvedValue(null);
    await show("operations_head");
    expect(screen.getByRole("alert")).toHaveTextContent(/could not be loaded/);
    expect(screen.queryByText("Add a person")).not.toBeInTheDocument();
    expect(screen.queryByText("End Ravi S.")).not.toBeInTheDocument();
  });

  it.each([
    ["team_lead", false],
    ["digital_marketing_head", false],
    ["account_manager", true],
    ["business_head", true],
  ] as const)("%s: as before, everybody", async (role, mayEdit) => {
    await show(role, mayEdit);
    expect(loadTeamChoices).not.toHaveBeenCalled();
    expect(offered()).toEqual(expect.arrayContaining(["Tara T.", "Uma U."]));
    expect(screen.getByText("End Sales Person")).toBeInTheDocument();
  });

  it("offers an employee nothing", async () => {
    await show("employee");
    expect(loadTeamChoices).not.toHaveBeenCalled();
    expect(screen.queryByText("Add a person")).not.toBeInTheDocument();
    expect(screen.queryByText("End Ravi S.")).not.toBeInTheDocument();
  });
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
