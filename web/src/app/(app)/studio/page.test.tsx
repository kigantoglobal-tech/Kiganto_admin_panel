import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { StudioItem } from "./_lib/data";
import {
  type ReadyItem,
  type Replacement,
  type StudioLine,
  studioPackages,
} from "./_lib/overview";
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
  loadReviewers: vi.fn(),
  loadStudioMonth: vi.fn(),
  loadReplacements: vi.fn(),
  loadReplacementDays: vi.fn(),
  loadReadyItems: vi.fn(),
  canFile: vi.fn(),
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
  acceptReplacement: vi.fn(),
  deliverReplacement: vi.fn(),
}));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => (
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
  data.loadReviewers.mockResolvedValue([]);
  data.canFile.mockResolvedValue(false);
  data.loadStudioMonth.mockResolvedValue({ lines: [], packages: [] });
  data.loadReplacements.mockResolvedValue([]);
  data.loadReplacementDays.mockResolvedValue(5);
  data.loadReadyItems.mockResolvedValue([]);
});
afterEach(cleanup);

const board = async (params: Record<string, string> = {}) =>
  render(
    await StudioPage({
      searchParams: Promise.resolve({ tab: "board", ...params }),
    }),
  );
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
    data.canFile.mockResolvedValue(true);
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
    expect(screen.getByLabelText("Delivery")).toHaveValue("1");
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

const LINE: StudioLine = {
  id: "m1",
  brand_id: BRAND,
  brand_slug: "demo-foods",
  brand_name: "Demo Foods",
  service_code: "video_production",
  service: "Video production",
  deliverable: "Reels",
  unit: "videos",
  planned_qty: 8,
  total_qty: 3,
  behind: false,
  replaced: false,
};
const REQUEST: Replacement = {
  handoff_id: "h1",
  status: "accepted",
  asked_at: "2020-01-01T06:00:00Z",
  due_on: "2020-01-08",
  asked_by: "Vikram S.",
  from_department: "Performance ads",
  brand_id: BRAND,
  brand_name: "Demo Foods",
  ad_name: "Winter sale 1",
  format: null,
  platform: "meta",
  may: true,
};

describe("/studio, the overview", () => {
  const overview = async (params: Record<string, string> = {}) =>
    render(await StudioPage({ searchParams: Promise.resolve(params) }));
  const current = () =>
    within(screen.getByRole("navigation", { name: "Studio views" }))
      .getAllByRole("link")
      .find((a) => a.getAttribute("aria-current") === "page")?.textContent;

  it("comes first; a filter in the address opens the board", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "studio"));
    data.loadBoard.mockResolvedValue([]);
    await overview();
    expect(current()).toBe("Overview");
    expect(data.loadBoard).not.toHaveBeenCalled();
    cleanup();
    await overview({ brand: BRAND });
    expect(current()).toBe("Production board");
    expect(data.loadStudioMonth).toHaveBeenCalledTimes(1);
    cleanup();
    await overview({ stage: "nonsense" });
    expect(current()).toBe("Overview");
  });

  it("shows output, packages and what is not taken, and says what is missing", async () => {
    requireMe.mockResolvedValue(meFor("account_manager"));
    const lines = [
      LINE,
      { ...LINE, id: "m2", deliverable: "Films", total_qty: null },
    ];
    data.loadStudioMonth.mockResolvedValue({
      lines,
      packages: studioPackages(
        lines,
        [
          { code: "video_production", name: "Video production" },
          { code: "photography", name: "Photography" },
        ],
        [],
      ),
    });
    await overview();
    const output = screen.getByRole("list", {
      name: "Output this month by service",
    });
    expect(output).toHaveTextContent("3/16");
    expect(output).toHaveTextContent("1 line not counted yet");
    const card = screen.getByRole("list", {
      name: "Studio package of Demo Foods",
    });
    expect(card).toHaveTextContent("3/8");
    expect(card).toHaveTextContent("Not counted yet, plan 8");
    expect(screen.getByText("Not taken: Photography")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /\+1/ })).toBeNull();
  });

  it("shows the agreed working days from the settings, and none when they are not set", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    await overview();
    expect(screen.getByText(/within 5 working days/)).toBeInTheDocument();
    cleanup();
    data.loadReplacementDays.mockResolvedValue(null);
    await overview();
    expect(screen.queryByText(/working days/)).toBeNull();
  });

  it("offers the next step of a request only to who may take it, and closes it only with an item", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "studio"));
    const buttons = async (
      row: Partial<Replacement>,
      items: ReadyItem[] | null = [],
    ) => {
      cleanup();
      data.loadReplacements.mockResolvedValue([{ ...REQUEST, ...row }]);
      data.loadReadyItems.mockResolvedValue(items);
      await overview();
      return screen
        .queryAllByRole("form")
        .map((f) => f.getAttribute("aria-label"));
    };
    const ready = {
      id: ID,
      title: "New ad",
      brand_id: BRAND,
      delivered_on: "2020-01-07",
    };
    expect(await buttons({ status: "requested" })).toEqual([
      "Accept the request for Winter sale 1",
    ]);
    expect(screen.getByText(/^Needed by .*, late$/)).toBeInTheDocument();
    expect(await buttons({ status: "requested", may: false })).toEqual([]);
    expect(await buttons({ may: false }, [ready])).toEqual([]);
    expect(await buttons({})).toEqual([]);
    expect(
      screen.getByText(/No finished item of this brand yet/),
    ).toBeInTheDocument();
    expect(await buttons({}, [{ ...ready, brand_id: "other" }])).toEqual([]);
    expect(await buttons({}, null)).toEqual([]);
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
    await buttons({}, [ready]);
    expect(screen.getByLabelText("The new ad")).toHaveTextContent("New ad");
    await buttons({ may: null });
    expect(screen.getByText(/could not be checked/)).toBeInTheDocument();
  });

  it("does not take a failed read for nothing", async () => {
    requireMe.mockResolvedValue(meFor("business_head"));
    data.loadStudioMonth.mockResolvedValue(null);
    data.loadReplacements.mockResolvedValue(null);
    await overview();
    expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText(/No open request/)).toBeNull();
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
    data.loadRights.mockResolvedValue({
      write: false,
      review: true,
      clientAnswer: true,
    });
    await page({ stage: "internal_review" });
    expect(screen.queryByRole("form")).toBeNull();
    cleanup();
    await page({ stage: "client_review" });
    expect(
      screen.getByRole("form", { name: "Client answer" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Client approval of these files is not recorded/),
    ).toBeInTheDocument();
    cleanup();
    // An Account Manager of another brand reviews nothing here (L-2).
    data.loadRights.mockResolvedValue({
      write: false,
      review: true,
      clientAnswer: false,
    });
    await page({ stage: "client_review" });
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("names who can approve and offers no way past internal review until then (M-1)", async () => {
    const lead = meFor("team_lead", "studio");
    requireMe.mockResolvedValue(lead);
    data.loadRights.mockResolvedValue({
      write: true,
      review: true,
      clientAnswer: false,
    });
    data.loadReviewers.mockResolvedValue(["Bharat T.", "Isha T."]);
    const waiting = {
      stage: "internal_review" as const,
      brief_ready: true,
      asset_url: "https://drive.example/final",
      // This lead worked on it before giving it to someone else.
      worker_ids: [lead.person.id, ITEM.owner_id],
    };
    await page(waiting);
    expect(
      screen.getByText("Can approve it: Bharat T., Isha T."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Internal review" })).toBeNull();
    for (const name of ["Move to client review", "Move to delivered"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    cleanup();
    data.loadReviewers.mockResolvedValue([]);
    await page(waiting);
    expect(
      screen.getByText(/Nobody else can approve this item yet/),
    ).toBeInTheDocument();
    cleanup();
    await page({ ...waiting, approved_by_id: BRAND });
    expect(
      screen.getByRole("button", { name: "Move to client review" }),
    ).toBeInTheDocument();
  });

  it("takes the files form away once the files are fixed (H-2)", async () => {
    const delivered = {
      stage: "delivered" as const,
      brief_ready: true,
      asset_url: "https://drive.example/final",
      delivered_on: "2020-01-05",
      handover_ok: true,
    };
    const files = () => screen.queryByRole("form", { name: "Final files" });
    requireMe.mockResolvedValue(meFor("employee", "studio"));
    data.loadRights.mockResolvedValue({ write: true, review: false });
    await page(delivered);
    expect(files()).toBeNull();
    expect(screen.getByText(/The files are fixed now/)).toBeInTheDocument();
    expect(
      screen.getByText("Internal approval of these files is not recorded."),
    ).toBeInTheDocument();
    cleanup();
    requireMe.mockResolvedValue(meFor("team_lead", "studio"));
    await page(delivered);
    expect(files()).toBeInTheDocument();
    cleanup();
    data.loadItemHandoffs.mockResolvedValue([
      {
        id: "h1",
        status: "requested",
        due_on: "2020-01-09",
        to_department: { name: "Performance ads" },
      },
    ]);
    await page(delivered);
    expect(files()).toBeNull();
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

  it("does not offer a team that still has an open handoff (Q-4)", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "studio"));
    data.loadRights.mockResolvedValue({ write: true, review: true });
    const handoff = {
      id: "h1",
      status: "accepted",
      due_on: "2020-01-09",
      to_department_id: "d2",
      to_department: { name: "Performance ads" },
    };
    const teams = async (status: string) => {
      data.loadItemHandoffs.mockResolvedValue([{ ...handoff, status }]);
      await page({
        stage: "delivered",
        brief_ready: true,
        asset_url: "https://drive.example/final",
        handover_ok: true,
      });
      const names = within(screen.getByRole("form", { name: "Hand over" }))
        .getAllByRole("option")
        .map((o) => o.textContent);
      const said = screen.queryByText(/Already handed over/) !== null;
      cleanup();
      return [names, said];
    };
    expect(await teams("accepted")).toEqual([["Choose a department"], true]);
    expect(await teams("declined")).toEqual([
      ["Choose a department", "Performance ads"],
      false,
    ]);
  });

  it("tells an owner who is not on the brand why there are no forms (Q-3)", async () => {
    const me = meFor("employee", "studio");
    requireMe.mockResolvedValue(me);
    data.loadRights.mockResolvedValue({ write: false, review: false });
    await page({ owner_id: me.person.id });
    expect(screen.getByRole("note")).toHaveTextContent(
      "you are not on its brand",
    );
    cleanup();
    await page();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("says when the rights could not be loaded, instead of looking read-only (Q-6)", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "studio"));
    data.loadRights.mockResolvedValue(null);
    await page();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "What you may do with this item could not be loaded",
    );
    expect(screen.queryByRole("form")).toBeNull();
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
    data.canFile.mockResolvedValue(true);
    render(await NewPage({ searchParams: Promise.resolve({ brand: BRAND }) }));
    expect(screen.getByRole("option", { name: "Reels" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Old films" })).toBeNull();
    expect(screen.getByLabelText("Brand")).toHaveValue(BRAND);
    cleanup();
    requireMe.mockResolvedValue(meFor("account_manager"));
    data.canFile.mockResolvedValue(false);
    render(await NewPage({ searchParams: Promise.resolve({ brand: BRAND }) }));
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
