import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { StudioItem } from "./_lib/data";
import CategoriesPage from "./categories/page";
import NewPage from "./new/page";
import StudioPage from "./page";
import ItemPage from "./[id]/page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const data = vi.hoisted(() => ({
  loadBoard: vi.fn(),
  loadOptions: vi.fn(),
  loadItem: vi.fn(),
  loadRights: vi.fn(),
  loadReviews: vi.fn(),
  loadItemHandoffs: vi.fn(),
  loadSowLines: vi.fn(),
  loadCategories: vi.fn(),
  editsCategories: vi.fn(),
}));
vi.mock("./_lib/data", () => ({
  ...data,
  BOARD_LIMIT: 300,
  DELIVERED_DAYS: 30,
}));
vi.mock("./actions", () => ({
  createItem: vi.fn(),
  savePlan: vi.fn(),
  saveBrief: vi.fn(),
  moveItem: vi.fn(),
  saveFiles: vi.fn(),
  saveChecks: vi.fn(),
  recordReview: vi.fn(),
  handOver: vi.fn(),
  addCategory: vi.fn(),
  saveCategory: vi.fn(),
}));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));
vi.mock("@/components/threads/PageRemarksBar", () => ({
  PageRemarksBar: ({ pageKey }: { pageKey: string }) => (
    <button type="button">Remarks on this page: {pageKey}</button>
  ),
}));

const ID = "e2e58000-0000-4000-8000-000000000001";
const BRAND = "b0000000-0000-4000-8000-000000000001";
const ITEM: StudioItem = {
  id: ID,
  title: "Snack box shoot",
  type: "photo",
  stage: "brief",
  brand_id: BRAND,
  brand: { id: BRAND, slug: "demo-foods", name: "Demo Foods" },
  category_id: null,
  category: null,
  owner_id: "a0000000-0000-4000-8000-000000000010",
  owner: { id: "a0000000-0000-4000-8000-000000000010", name: "Jai T." },
  sow_item_id: null,
  sow_item: null,
  brief_ready: false,
  brief_ready_at: null,
  shot_list_url: null,
  shoot_date: null,
  location: null,
  due_on: "2020-01-06",
  delivered_on: null,
  asset_url: null,
  handover_ok: null,
  rework: null,
  rework_reason: null,
  updated_by_name: "Isha T.",
  updated_at: "2020-01-02T05:00:00Z",
  worker_ids: null,
  approved_by_id: null,
  client_approved_at: null,
};
const OPTIONS = {
  brands: [{ id: BRAND, label: "Demo Foods" }],
  categories: [
    { id: "c1", code: "reel", name: "Reels", active: true },
    { id: "c2", code: "old", name: "Old films", active: false },
  ],
  owners: [{ id: ITEM.owner_id, label: "Jai T." }],
  departments: [
    { id: "d1", label: "Studio", code: "studio" },
    { id: "d2", label: "Performance ads", code: "performance_ads" },
  ],
};

beforeEach(() => {
  requireMe.mockReset();
  for (const load of Object.values(data)) load.mockReset();
  data.loadOptions.mockResolvedValue(OPTIONS);
  data.loadReviews.mockResolvedValue([]);
  data.loadItemHandoffs.mockResolvedValue([]);
  data.loadSowLines.mockResolvedValue([]);
});
afterEach(cleanup);

const board = async (params: Record<string, string> = {}) =>
  render(await StudioPage({ searchParams: Promise.resolve(params) }));
const page = async (item: Partial<StudioItem> = {}) => {
  data.loadItem.mockResolvedValue({ ...ITEM, ...item });
  render(await ItemPage({ params: Promise.resolve({ id: ID }) }));
};

describe("/studio", () => {
  it.each(["hr", "finance", "sales_exec", "portal_admin"] as const)(
    "is not for %s (docs/04 §3)",
    async (role) => {
      requireMe.mockResolvedValue(meFor(role));
      await board();
      expect(
        screen.getByRole("heading", { name: "You do not have access to this" }),
      ).toBeInTheDocument();
      expect(data.loadBoard).not.toHaveBeenCalled();
    },
  );

  it("puts each item under its stage with owner, due word and what the brief needs", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "studio"));
    data.loadBoard.mockResolvedValue([ITEM]);
    await board();
    const column = screen.getByRole("region", { name: "Brief, 1" });
    expect(
      within(column).getByRole("link", { name: "Snack box shoot" }),
    ).toHaveAttribute("href", `/studio/${ID}`);
    expect(within(column).getByText(/, late$/)).toBeInTheDocument();
    expect(
      within(column).getByText(
        "Brief needs: category, brief or shot list link, shoot date, location",
      ),
    ).toBeInTheDocument();
    expect(within(column).getByText("Updated by Isha T.")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Shoot or generate, 0" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New item" })).toBeInTheDocument();
  });

  it("reads the filters from the URL and ignores bad values", async () => {
    requireMe.mockResolvedValue(meFor("business_head"));
    data.loadBoard.mockResolvedValue([]);
    await board({
      brand: BRAND,
      type: "photo",
      stage: "cancelled",
      late: "1",
      owner: "x' or 1=1",
      category: "nope",
    });
    expect(data.loadBoard.mock.calls[0][0]).toEqual({
      brand: BRAND,
      type: "photo",
      stage: "cancelled",
      late: true,
      owner: null,
      category: null,
    });
    expect(screen.getByLabelText("Brand")).toHaveValue(BRAND);
    expect(screen.getByLabelText("Stage")).toHaveValue("cancelled");
    expect(screen.getByLabelText("Late only")).toBeChecked();
    expect(
      screen.getByRole("heading", { name: "No items match these filters" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "New item" })).toBeNull();
  });

  it("names a hidden brand and shows the error state on failure", async () => {
    requireMe.mockResolvedValue(meFor("operations_head"));
    data.loadBoard.mockResolvedValue([{ ...ITEM, brand: null }]);
    await board();
    expect(screen.getByText(/Brand hidden/)).toBeInTheDocument();
    cleanup();
    data.loadBoard.mockResolvedValue(null);
    await board();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The board could not be loaded",
    );
  });
});

describe("/studio/[id]", () => {
  it("shows a reader the item, what is missing, and no form", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    data.loadRights.mockResolvedValue({ write: false, review: false });
    await page();
    expect(
      within(
        screen.getByRole("list", { name: "Missing from the brief" }),
      ).getAllByRole("listitem"),
    ).toHaveLength(4);
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("gives the lead the plan with the categories in use, and no production before the brief", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "studio"));
    data.loadRights.mockResolvedValue({ write: true, review: true });
    await page();
    expect(screen.getByRole("form", { name: "Plan" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Reels" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Old films" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Move to scheduled" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Move to shoot or generate" }),
    ).toBeNull();
    expect(screen.queryByRole("form", { name: "Internal review" })).toBeNull();
  });

  it("gives an employee the brief, stages and files, not the plan or the checks", async () => {
    requireMe.mockResolvedValue(meFor("employee", "studio"));
    data.loadRights.mockResolvedValue({ write: true, review: false });
    await page();
    expect(screen.getByRole("form", { name: "Brief" })).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Final files" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Plan" })).toBeNull();
    expect(screen.queryByRole("form", { name: "Team Lead checks" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel item" })).toBeNull();
  });

  it("lets the Account Manager record the client's answer at client review only", async () => {
    requireMe.mockResolvedValue(meFor("account_manager"));
    data.loadRights.mockResolvedValue({ write: false, review: true });
    await page({ stage: "internal_review" });
    expect(screen.queryByRole("form")).toBeNull();
    cleanup();
    await page({ stage: "client_review" });
    expect(
      screen.getByRole("form", { name: "Client answer" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Client approval is not recorded/),
    ).toBeInTheDocument();
  });

  it("offers the handover once delivered and checked, never back to Studio", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "studio"));
    data.loadRights.mockResolvedValue({ write: true, review: true });
    const delivered = {
      stage: "delivered" as const,
      brief_ready: true,
      delivered_on: "2020-01-05",
      asset_url: "https://drive.example/final",
    };
    await page(delivered);
    expect(screen.queryByRole("form", { name: "Hand over" })).toBeNull();
    cleanup();
    await page({ ...delivered, handover_ok: true });
    const to = within(
      screen.getByRole("form", { name: "Hand over" }),
    ).getByLabelText("Next team");
    expect(
      within(to)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Choose a department", "Performance ads"]);
    expect(
      screen.getByRole("link", { name: "Open the final files" }),
    ).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("says when the item is not available", async () => {
    requireMe.mockResolvedValue(meFor("employee", "studio"));
    data.loadItem.mockResolvedValue(null);
    render(await ItemPage({ params: Promise.resolve({ id: ID }) }));
    expect(
      screen.getByRole("heading", {
        name: "This studio item is not available",
      }),
    ).toBeInTheDocument();
  });
});

describe("/studio/new and /studio/categories", () => {
  it("offers only the categories in use, and refuses roles that file none", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "studio"));
    render(await NewPage());
    expect(screen.getByRole("option", { name: "Reels" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Old films" })).toBeNull();
    cleanup();
    requireMe.mockResolvedValue(meFor("account_manager"));
    render(await NewPage());
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("says the list is a draft only to the person who edits it (Q-17)", async () => {
    requireMe.mockResolvedValue(meFor("employee", "studio"));
    data.loadCategories.mockResolvedValue(OPTIONS.categories);
    data.editsCategories.mockResolvedValue(false);
    render(await CategoriesPage());
    expect(screen.queryByText(/draft/)).toBeNull();
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getByText("(no longer used)")).toBeInTheDocument();
    cleanup();
    data.editsCategories.mockResolvedValue(true);
    render(await CategoriesPage());
    expect(screen.getByText(/This is a draft list/)).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Category Reels" }),
    ).toBeInTheDocument();
  });
});
