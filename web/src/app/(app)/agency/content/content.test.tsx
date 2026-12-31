import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { BrandContent } from "@/app/(app)/brands/_components/BrandContent";
import PostPage from "./[id]/page";
import AccountsPage from "./accounts/page";
import ChecklistsPage from "./checklists/page";
import NewPostPage from "./new/page";
import ContentPage from "./page";
import { PostForm } from "./_components/forms";
import type { Account, PostDetail } from "./_lib/data";
import type { MonthPlan } from "./_lib/model";
import { postStart } from "./_lib/start";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const data = vi.hoisted(() => ({
  loadPosts: vi.fn(),
  loadLatePosts: vi.fn(),
  loadMonthPlans: vi.fn(),
  loadWritable: vi.fn(),
  loadAccountChoices: vi.fn(),
  loadPost: vi.fn(),
  loadPostRights: vi.fn(),
  loadQcReviewers: vi.fn(),
  loadPostReviews: vi.fn(),
  loadOptions: vi.fn(),
  loadBrandChoices: vi.fn(),
  loadTemplates: vi.fn(),
  loadAccounts: vi.fn(),
  loadSowLines: vi.fn(),
}));
vi.mock("./_lib/data", () => ({
  ...data,
  POST_LIMIT: 500,
  LATE_LIMIT: 30,
  accountLabel: (a: { platform: string; handle: string }) =>
    `${a.platform}, ${a.handle}`,
}));
const server = vi.hoisted(() => ({
  sent: [] as Record<string, string>[],
  answer: null as null | object,
}));
vi.mock("@/app/(app)/tasks/_lib/data", () => ({
  loadSowLines: data.loadSowLines,
}));
vi.mock("./actions", () => {
  const act = async (_previous: object, form: FormData) => {
    const values = Object.fromEntries(form) as Record<string, string>;
    server.sent.push(values);
    return server.answer ?? { error: "Refused", values };
  };
  return Object.fromEntries(
    "chooseTemplate createAccount createPost createShortPost createTemplate movePost passQc publishPost recordLive reviewPost saveAccount saveCorrect saveLive savePeople savePost saveTemplate takeBackLive"
      .split(" ")
      .map((name) => [name, act]),
  );
});
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: (props: { label: string; recordId: string }) => (
    <button
      type="button"
      aria-label={`Remarks on ${props.label}`}
      data-record={props.recordId}
    />
  ),
}));
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => (
    <button type="button">Remarks on this page: {pageKey}</button>
  ),
}));

const ID = "33000000-0000-4000-8000-000000000001";
const BRAND = "b0000000-0000-4000-8000-000000000001";
const ACCOUNT = "33000000-0000-4000-8000-0000000000a1";
const LINE = "33000000-0000-4000-8000-0000000000d1";
const OTHER = { id: "p9", name: "Kavya F." };
const POST: PostDetail = {
  id: ID,
  title: "Soup of the week",
  format: "reel",
  status: "internal_review",
  brand_id: BRAND,
  brand: { id: BRAND, slug: "demo", name: "Demo Foods", kind: "client" },
  social_account_id: ACCOUNT,
  account: { id: ACCOUNT, platform: "instagram", handle: "@demo" },
  planned_publish_at: "2026-12-24T12:30:00Z",
  owner_id: "p9",
  owner: OTHER,
  qc_passed_at: null,
  client_approved_at: null,
  published_at: null,
  published_url: null,
  caption: "Warm\nsoup <b>today</b>",
  designer_id: null,
  designer: null,
  studio_item_id: null,
  studio_item: null,
  sow_item_id: null,
  sow_item: null,
  asset_url: "javascript:alert(1)",
  content_version: 3,
  worker_ids: ["p9"],
  qc_checklist: null,
  qc_passer: null,
  qc_late_reason: null,
  publish_correct: true,
  views: null,
  reach: null,
  engagements: null,
  external_post_id: null,
};
const PLAN: MonthPlan = {
  brand_id: BRAND,
  brand: { slug: "demo", name: "Demo Foods" },
  from: "sow",
  planned: 12,
  published: 8,
  scheduled: 2,
  inWork: 1,
  toPlan: 1,
  unlinked: 0,
  accountsWithout: 0,
  behind: false,
};
const TEMPLATE = {
  id: "33000000-0000-4000-8000-0000000000c1",
  name: "General post checklist",
  items: [
    { code: "spelling", question: "Spelling is right", required: true },
    { code: "sound", question: "Works without sound", required: false },
  ],
  active: true,
  updated_at: "2026-12-01T00:00:00Z",
};
const OPTIONS = {
  brands: [{ id: BRAND, label: "Demo Foods" }],
  owners: [{ id: "p9", label: "Kavya F." }],
};
const as = (role: Parameters<typeof meFor>[0]) =>
  requireMe.mockResolvedValue(meFor(role));
const rights = (write: boolean, review = false, clientAnswer = false) =>
  data.loadPostRights.mockResolvedValue({ write, review, clientAnswer });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T09:00:00Z") });
  server.sent.length = 0;
  server.answer = null;
  as("team_lead");
  data.loadPosts.mockResolvedValue([POST]);
  data.loadLatePosts.mockResolvedValue([]);
  data.loadMonthPlans.mockResolvedValue([PLAN]);
  data.loadWritable.mockResolvedValue(new Set([BRAND]));
  data.loadAccountChoices.mockResolvedValue([
    { id: ACCOUNT, brandId: BRAND, label: "Instagram, @demo" },
    { id: "other", brandId: "b2", label: "Instagram, @other" },
  ]);
  data.loadPost.mockResolvedValue(POST);
  data.loadPostReviews.mockResolvedValue([]);
  data.loadOptions.mockResolvedValue(OPTIONS);
  data.loadBrandChoices.mockResolvedValue({ accounts: [], studioItems: [] });
  data.loadTemplates.mockResolvedValue([TEMPLATE]);
  data.loadQcReviewers.mockResolvedValue(["Kavya F."]);
  data.loadAccounts.mockResolvedValue([]);
  data.loadSowLines.mockResolvedValue([
    { id: LINE, brandId: BRAND, label: "8 reels (Social media)" },
  ]);
  rights(true, true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const calendar = async (query: Record<string, string> = {}) =>
  render(await ContentPage({ searchParams: Promise.resolve(query) }));
const page = async (more: Partial<PostDetail> = {}) => {
  data.loadPost.mockResolvedValue({ ...POST, ...more });
  render(await PostPage({ params: Promise.resolve({ id: ID }) }));
};

describe("the calendar", () => {
  it("shows the month as a table of days, and the same posts day by day for a phone", async () => {
    await calendar({ view: "month" });
    expect(data.loadPosts.mock.calls[0][1]).toMatchObject({
      from: "2026-11-30",
      to: "2027-01-03",
    });
    const grid = screen.getByRole("table", { name: "Posts this month" });
    expect(grid.parentElement).toHaveClass("relative", "hidden", "md:block");
    const cell = grid.querySelector('[data-day="2026-12-24"]') as HTMLElement;
    expect(within(cell).getByRole("link").getAttribute("href")).toBe(
      `/agency/content/${ID}`,
    );
    expect(cell.textContent).toContain("today");
    const list = screen.getByRole("list", { name: "Posts by day" });
    expect(list.className).toContain("md:hidden");
    expect(within(list).getByRole("button").dataset.record).toBe(ID);
    // The remark badge is in both; only one of them is shown at a time (G-15).
    within(cell).getByRole("button", { name: "Remarks on Soup of the week" });
  });

  it("keeps the filters, the view and the day in its links, and ignores what is no filter", async () => {
    await calendar({
      view: "week",
      day: "2026-12-10",
      brand: BRAND,
      platform: "instagram",
      status: "nonsense",
      owner: "nobody",
    });
    expect(data.loadPosts.mock.calls[0][0]).toEqual({
      brand: BRAND,
      platform: "instagram",
      account: null,
      owner: null,
      status: null,
    });
    const next = new URL(
      screen.getByRole("link", { name: "Next week" }).getAttribute("href")!,
      "http://x",
    );
    expect(Object.fromEntries(next.searchParams)).toEqual({
      view: "week",
      day: "2026-12-14",
      brand: BRAND,
      platform: "instagram",
    });
    expect(
      screen.getByRole("link", { name: "Clear filters" }).getAttribute("href"),
    ).toBe("/agency/content?view=week&day=2026-12-10");
    expect(
      screen.queryByRole("table", { name: "Posts this month" }),
    ).toBeNull();
  });

  it("opens the account an alert is about", async () => {
    await calendar({ account: ACCOUNT });
    expect(data.loadPosts.mock.calls[0][0].account).toBe(ACCOUNT);
    expect(
      screen
        .getByRole("link", { name: "Show all accounts" })
        .getAttribute("href"),
    ).toBe("/agency/content?view=days");
  });

  it("has only the days in the list view", async () => {
    await calendar({ view: "list" });
    expect(screen.queryByRole("table")).toBeNull();
    expect(data.loadLatePosts).not.toHaveBeenCalled();
    expect(
      screen.getByRole("list", { name: "Posts by day" }).className,
    ).not.toContain("hidden");
  });

  it("says when there is nothing, when it failed, and to whom it is closed", async () => {
    data.loadPosts.mockResolvedValue([]);
    await calendar({ view: "month" });
    screen.getByText("No posts planned in December 2026");
    cleanup();
    await calendar();
    screen.getByText("No posts planned in the next 10 days");
    cleanup();
    // Only the late ones failed: the ten days stay.
    data.loadLatePosts.mockResolvedValue(null);
    data.loadPosts.mockResolvedValue([POST]);
    await calendar();
    screen.getByText(/planned earlier and are not out yet could not be/);
    screen.getByRole("list", { name: "Posts by day" });
    expect(screen.queryByText(/The posts could not be loaded/)).toBeNull();
    cleanup();
    data.loadPosts.mockResolvedValue(null);
    await calendar();
    screen.getByText(/The posts could not be loaded/);
    cleanup();
    for (const role of [
      "hr",
      "finance",
      "portal_admin",
      "sales_exec",
    ] as const) {
      as(role);
      data.loadPosts.mockClear();
      await calendar();
      expect(data.loadPosts, role).not.toHaveBeenCalled();
      cleanup();
    }
    as("account_manager");
    await calendar();
    expect(screen.queryByRole("link", { name: "New post" })).toBeNull();
  });

  it("marks a post that is late, or live without QC", async () => {
    data.loadPosts.mockResolvedValue([
      { ...POST, planned_publish_at: "2026-12-23T12:30:00Z" },
      { ...POST, id: "x", published_at: "2026-12-24T08:00:00Z" },
    ]);
    await calendar({ view: "list" });
    screen.getByText("Not out yet");
    screen.getByText("Live without QC");
  });
});

describe("the first view", () => {
  const step = (name: string) => screen.queryByRole("button", { name });

  it("has a card for each day with posts, from today, and what is late above them", async () => {
    data.loadLatePosts.mockResolvedValue([
      {
        ...POST,
        id: "late",
        title: "Old soup",
        planned_publish_at: "2026-12-20T12:30:00Z",
      },
    ]);
    data.loadPosts.mockResolvedValue([
      POST,
      {
        ...POST,
        id: "x",
        title: "Salad",
        planned_publish_at: "2026-12-26T12:30:00Z",
      },
    ]);
    await calendar();
    expect(data.loadPosts.mock.calls[0][1]).toEqual({
      from: "2026-12-24",
      to: "2027-01-02",
    });
    expect(data.loadLatePosts.mock.calls[0][1]).toBe("2026-12-24");
    const late = screen.getByRole("list", { name: "Late posts" });
    expect(late.textContent).toContain("Sun 20 Dec, 6:00 pm");
    within(late).getByText("Not out yet");
    expect(
      within(screen.getByRole("list", { name: "Posts by day" }))
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["Thu 24 Dec · Today", "Sat 26 Dec"]);
    expect(screen.queryByRole("navigation", { name: "Other days" })).toBeNull();
  });

  it("opens the month when the address has a day and no view, as the alerts link", async () => {
    await calendar({ day: "2026-11-01", account: ACCOUNT });
    screen.getByRole("heading", { name: "November 2026" });
    screen.getByRole("table", { name: "Posts this month" });
  });

  it("sends a step without a form from the card, for the status it showed", async () => {
    data.loadPosts.mockResolvedValue([{ ...POST, status: "in_production" }]);
    await calendar();
    fireEvent.click(step("Send for review: Soup of the week")!);
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(server.sent[0]).toEqual({
      id: ID,
      from: "in_production",
      to: "internal_review",
    });
    await screen.findByText("Refused");
  });

  it("opens the post for a step with a form, and offers nothing on a brand one does not work on", async () => {
    await calendar();
    expect(
      screen
        .getByRole("link", { name: "Do the QC: Soup of the week" })
        .getAttribute("href"),
    ).toBe(`/agency/content/${ID}#post-qc`);
    cleanup();
    data.loadWritable.mockResolvedValue(new Set());
    data.loadPosts.mockResolvedValue([{ ...POST, status: "in_production" }]);
    await calendar();
    expect(step("Send for review: Soup of the week")).toBeNull();
    cleanup();
    // A reader is not even asked about.
    as("operations_head");
    data.loadWritable.mockClear();
    await calendar();
    expect(data.loadWritable).not.toHaveBeenCalled();
    expect(screen.queryByRole("form", { name: "Add a post" })).toBeNull();
  });
});

describe("this month, planned against published", () => {
  const row = async (plan: Partial<MonthPlan>) => {
    data.loadMonthPlans.mockResolvedValue([{ ...PLAN, ...plan }]);
    await calendar();
    return document.querySelector(`[data-plan="${BRAND}"]`)!.textContent;
  };
  it("says the numbers, and what still has no place on the calendar", async () => {
    expect(await row({})).toBe(
      "Demo Foods8/122 scheduled · 1 in work · 1 still to plan",
    );
    expect(
      screen.getByRole("link", { name: "Demo Foods" }).getAttribute("href"),
    ).toBe("/brands/demo?tab=content");
  });
  it("does not make a 0 of what is not counted or not planned (G-10)", async () => {
    expect(await row({ published: null })).toContain(
      "Not counted yet, plan 12",
    );
    cleanup();
    const none = await row({ from: null, planned: null, toPlan: null });
    expect(none).toContain("8 out");
    expect(none).toContain("No plan recorded");
    expect(none).not.toContain("still to plan");
  });
  it("says when it could not be read; the posts are still there", async () => {
    data.loadMonthPlans.mockResolvedValue(null);
    await calendar();
    screen.getByText(/The plans could not be loaded/);
    screen.getByRole("link", { name: "Soup of the week" });
  });
  it("folds the brands after the tenth", async () => {
    data.loadMonthPlans.mockResolvedValue(
      Array.from({ length: 12 }, (_, i) => ({ ...PLAN, brand_id: `b${i}` })),
    );
    await calendar();
    expect(
      within(
        screen.getByRole("list", { name: "Planned against published" }),
      ).getAllByRole("listitem"),
    ).toHaveLength(10);
    screen.getByText("2 more");
  });
});

describe("the short form", () => {
  it("offers the accounts of the chosen brand only, and keeps what was typed when refused", async () => {
    await calendar();
    const form = within(screen.getByRole("form", { name: "Add a post" }));
    const account = () =>
      form.getByLabelText("Account (optional)") as HTMLSelectElement;
    expect(account().options).toHaveLength(1);
    form.getByText("Choose the brand first.");
    fireEvent.change(form.getByLabelText("Brand"), {
      target: { value: BRAND },
    });
    expect([...account().options].map((o) => o.textContent)).toEqual([
      "Not chosen yet",
      "Instagram, @demo",
    ]);
    fireEvent.change(account(), { target: { value: ACCOUNT } });
    fireEvent.change(form.getByLabelText("Post title or hook"), {
      target: { value: "Soup" },
    });
    fireEvent.click(form.getByRole("button", { name: "Add to calendar" }));
    await form.findByText("Refused");
    expect(server.sent[0]).toMatchObject({
      brand_id: BRAND,
      social_account_id: ACCOUNT,
      day: "2026-12-26",
      time: "21:00",
      title: "Soup",
    });
    expect(account().value).toBe(ACCOUNT);
    expect(
      (form.getByLabelText("Post title or hook") as HTMLInputElement).value,
    ).toBe("Soup");
  });
});

describe("a post", () => {
  it("shows text as text, and no link that is not https", async () => {
    await page();
    expect(
      screen.getByText(/soup <b>today<\/b>/, { selector: "p" }).innerHTML,
    ).toContain("&lt;b&gt;");
    expect(
      screen.queryByRole("link", { name: /Open the final creative/ }),
    ).toBeNull();
  });

  it("gives the checklist to a Team Lead who did not work on it, for the version on the page", async () => {
    await page();
    const form = screen.getByRole("form", { name: "QC checklist" });
    const [first, second] = within(form).getAllByRole("group");
    expect(within(first).getAllByRole("radio")).toHaveLength(2);
    expect(within(second).getAllByRole("radio")).toHaveLength(3);
    fireEvent.click(within(first).getByRole("radio", { name: "Yes" }));
    fireEvent.click(
      within(second).getByRole("radio", { name: "Does not apply" }),
    );
    fireEvent.click(within(form).getByRole("button", { name: "Pass QC" }));
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(server.sent[0]).toEqual({
      id: ID,
      version: "3",
      template_id: TEMPLATE.id,
      "question:spelling": "Spelling is right",
      "question:sound": "Works without sound",
      "answer:spelling": "yes",
      "answer:sound": "na",
    });
    // Refused: the answers are still there.
    await screen.findByText("Refused");
    expect(
      (within(first).getByRole("radio", { name: "Yes" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(
      within(form).queryByLabelText("Why does QC come after the post?"),
    ).toBeNull();
  });

  it("names who can do QC to everyone else, and to a lead who worked on it", async () => {
    as("employee");
    rights(true);
    await page();
    expect(screen.queryByRole("form", { name: "QC checklist" })).toBeNull();
    screen.getByText("Can do it: Kavya F.");
    cleanup();
    as("team_lead");
    rights(true, true);
    await page({ worker_ids: ["p9", meFor("team_lead").person.id] });
    expect(screen.queryByRole("form", { name: "QC checklist" })).toBeNull();
    expect(screen.queryByRole("form", { name: "Ask for changes" })).toBeNull();
    screen.getByText(/You worked on this post, so another Team Lead/);
  });

  it.each(["business_head", "founder"] as const)(
    "%s: does what a Team Lead does, QC of a post of their own included (note 15)",
    async (role) => {
      as(role);
      rights(true, true);
      await page({ worker_ids: [meFor(role).person.id] });
      screen.getByRole("form", { name: "QC checklist" });
      screen.getByRole("form", { name: "Ask for changes" });
      screen.getByRole("heading", { name: "Owner and designer" });
    },
  );

  it("starts the checklist again when its questions change under the open form", async () => {
    const open = async () => PostPage({ params: Promise.resolve({ id: ID }) });
    const { rerender } = render(await open());
    fireEvent.click(screen.getAllByRole("radio", { name: "Yes" })[0]);
    // The same code, other words: a yes to the old ones is no yes to these.
    data.loadTemplates.mockResolvedValue([
      {
        ...TEMPLATE,
        items: [{ ...TEMPLATE.items[0], question: "The client agreed" }],
      },
    ]);
    rerender(await open());
    expect(
      (screen.getByRole("radio", { name: "Yes" }) as HTMLInputElement).checked,
    ).toBe(false);
    screen.getByText("The client agreed");
  });

  it("keeps QC from the people of the Studio item too", async () => {
    const me = meFor("team_lead").person.id;
    const studio_item = {
      id: "s1",
      title: "Film",
      asset_url: null,
      stage: "edit",
      owner_id: me,
      worker_ids: null,
    };
    await page({ studio_item_id: "s1", studio_item });
    expect(screen.queryByRole("form", { name: "QC checklist" })).toBeNull();
    screen.getByText(/You worked on this post, so another Team Lead/);
    cleanup();
    // Before production an owner has done nothing yet.
    await page({
      studio_item_id: "s1",
      studio_item: { ...studio_item, stage: "brief" },
    });
    screen.getByRole("form", { name: "QC checklist" });
  });

  it("asks for the account before it offers to schedule, except for a blog post", async () => {
    as("employee");
    rights(true);
    const approved = {
      status: "approved" as const,
      qc_passed_at: "2026-12-23T08:00:00Z",
      social_account_id: null,
      account: null,
    };
    await page(approved);
    screen.getByText(/Choose the account under Edit the post/);
    expect(
      screen.queryByRole("button", { name: "Mark as scheduled" }),
    ).toBeNull();
    cleanup();
    await page({ ...approved, format: "blog" });
    screen.getByRole("button", { name: "Mark as scheduled" });
  });

  it("links the post to a line of the brand's SOW", async () => {
    await page({ sow_item_id: "gone", sow_item: null });
    const line = screen.getByLabelText(
      "SOW line it delivers (optional)",
    ) as HTMLSelectElement;
    expect([...line.options].map((o) => o.textContent)).toEqual([
      "Not linked",
      "8 reels (Social media)",
      "The one chosen now (hidden from you)",
    ]);
    expect(line.value).toBe("gone");
    expect(data.loadSowLines).toHaveBeenCalledWith(BRAND);
    cleanup();
    data.loadSowLines.mockResolvedValue(null);
    await page();
    screen.getByText(/The lines could not be loaded/);
  });

  it("asks why for a post that went out without QC", async () => {
    await page({
      status: "in_production",
      published_at: "2026-12-24T08:00:00Z",
      published_url: "https://www.instagram.com/p/x/",
    });
    screen.getByText(/This post is live without QC\./);
    screen.getByLabelText("Why does QC come after the post?");
    expect(screen.queryByRole("form", { name: "Move the post" })).toBeNull();
    expect(screen.queryByRole("form", { name: "Post" })).toBeNull();
    screen.getByRole("button", { name: /take the link back/ });
  });

  it("gives the client's answer to who may record it, and nothing else to the Account Manager", async () => {
    as("account_manager");
    rights(false, true, true);
    await page({
      status: "client_review",
      qc_passed_at: "2026-12-23T08:00:00Z",
    });
    screen.getByRole("form", { name: "Client answer" });
    expect(screen.getAllByRole("form")).toHaveLength(1);
    cleanup();
    await page();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("offers publishing with the link once it is scheduled, and warns before a change", async () => {
    as("employee");
    rights(true);
    await page({ status: "scheduled", qc_passed_at: "2026-12-23T08:00:00Z" });
    screen.getByRole("form", { name: "Mark as published" });
    screen.getByText(/takes QC and the client's approval away/);
    const moves = screen.getByRole("form", { name: "Move the post" });
    expect(
      within(moves)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Take off the schedule", "Back to internal review"]);
  });

  it("shows figures that were read, and says when there are none", async () => {
    const live = {
      status: "published" as const,
      qc_passed_at: "2026-12-23T08:00:00Z",
      published_at: "2026-12-24T08:00:00Z",
      published_url: "https://www.instagram.com/p/x/",
    };
    await page(live);
    screen.getByText(/No figures read yet/);
    cleanup();
    await page({ ...live, external_post_id: "1", views: 150000, reach: null });
    screen.getByText("1,50,000");
    expect(screen.getAllByText("Not available")).toHaveLength(2);
  });

  it("hides the forms when the database cannot say what is allowed", async () => {
    data.loadPostRights.mockResolvedValue(null);
    await page();
    screen.getByText(/could not be checked/);
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("does not tell a hidden post from a missing one", async () => {
    data.loadPost.mockResolvedValue(null);
    render(await PostPage({ params: Promise.resolve({ id: ID }) }));
    screen.getByText("This post is not available");
    cleanup();
    data.loadPost.mockClear();
    render(await PostPage({ params: Promise.resolve({ id: "x" }) }));
    screen.getByText("This post is not available");
    expect(data.loadPost).not.toHaveBeenCalled();
  });
});

describe("an open form while somebody else saves", () => {
  const form = (more: Partial<PostDetail> = {}) => (
    <PostForm
      id={ID}
      start={postStart({ ...POST, ...more })}
      accounts={[]}
      studioItems={[]}
      sowLines={[]}
    />
  );
  it("sends what it was opened with, and waits with the new values", async () => {
    const { rerender } = render(form());
    fireEvent.change(screen.getByLabelText("Working title"), {
      target: { value: "Soup of the year" },
    });
    rerender(form({ caption: "Somebody else's words" }));
    expect(
      (screen.getByLabelText("Caption (optional)") as HTMLTextAreaElement)
        .value,
    ).toBe(POST.caption);
    screen.getByRole("button", { name: "Load the new values" });
    fireEvent.click(screen.getByRole("button", { name: "Save post" }));
    await waitFor(() => expect(server.sent).toHaveLength(1));
    // The old caption travels with the old "was": the save then leaves the newer one alone.
    expect(server.sent[0]["was:caption"].replace(/\r/g, "")).toBe(POST.caption);
    expect(server.sent[0]["was:title"]).toBe(POST.title);
  });
});

describe("the other pages", () => {
  it("opens a new post for the asked brand and day; only the Team Lead gives it to others", async () => {
    const open = async () =>
      render(
        await NewPostPage({
          searchParams: Promise.resolve({ brand: BRAND, day: "2026-12-30" }),
        }),
      );
    await open();
    expect((screen.getByLabelText("Brand") as HTMLSelectElement).value).toBe(
      BRAND,
    );
    expect(
      (screen.getByLabelText("Planned date and time") as HTMLInputElement)
        .value,
    ).toBe("2026-12-30T18:00");
    screen.getByLabelText("Owner");
    cleanup();
    as("founder");
    await open();
    screen.getByLabelText("Owner");
    cleanup();
    as("employee");
    await open();
    expect(screen.queryByLabelText("Owner")).toBeNull();
    cleanup();
    as("account_manager");
    await open();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("lists the accounts with what was read, and no error code; the lead side edits", async () => {
    const account: Account = {
      id: ACCOUNT,
      platform: "instagram",
      handle: "a".repeat(80),
      brand_id: BRAND,
      brand: { id: BRAND, slug: "demo", name: "Demo Foods" },
      connection_status: "access_removed",
      posts_per_month_target: null,
      owner_id: null,
      owner: null,
      last_synced_at: "2026-12-23T20:30:00Z",
      last_error: "graph.10",
      external_id: "1",
      followers: { count: 123456, date: "2026-12-23" },
    };
    data.loadAccounts.mockResolvedValue([account]);
    const open = async () =>
      render(await AccountsPage({ searchParams: Promise.resolve({}) }));
    await open();
    screen.getByText(/1,23,456 followers on Wed 23 Dec/);
    expect(document.body.textContent).toContain("Access was taken away");
    expect(document.body.textContent).not.toContain("graph");
    screen.getByRole("form", { name: /^Edit instagram/ });
    screen.getByRole("form", { name: "New social account" });
    cleanup();
    as("business_head");
    await open();
    screen.getByRole("form", { name: "New social account" });
    cleanup();
    as("employee");
    await open();
    expect(screen.queryByRole("form")).toBeNull();
    expect(data.loadOptions).toHaveBeenCalledTimes(2);
  });

  it("shows the checklists to all and lets Team Leads change them", async () => {
    data.loadTemplates.mockResolvedValue([
      TEMPLATE,
      { ...TEMPLATE, id: "t2", name: "Reels", active: false },
    ]);
    for (const role of ["business_head", "founder", "team_lead"] as const) {
      cleanup();
      as(role);
      render(await ChecklistsPage());
      screen.getByRole("form", { name: "Use Reels" });
    }
    expect(
      screen.queryByRole("form", { name: "Use General post checklist" }),
    ).toBeNull();
    screen.getByRole("form", { name: "New checklist" });
    cleanup();
    as("employee");
    data.loadTemplates.mockResolvedValue([{ ...TEMPLATE, active: false }]);
    render(await ChecklistsPage());
    expect(screen.queryByRole("form")).toBeNull();
    screen.getByText(/No checklist is in use, so no QC can pass/);
  });

  it("has the brand's posts on its Content tab, for who reads posts", async () => {
    render(await BrandContent({ brand: { id: BRAND, name: "Demo Foods" } }))!;
    expect(data.loadPosts.mock.calls[0]).toEqual([
      {
        brand: BRAND,
        platform: null,
        account: null,
        owner: null,
        status: null,
      },
      { from: "2026-12-10", to: "2027-01-23" },
    ]);
    screen.getByRole("link", { name: "Soup of the week" });
    as("finance");
    expect(
      await BrandContent({ brand: { id: BRAND, name: "Demo Foods" } }),
    ).toBeNull();
  });
});
