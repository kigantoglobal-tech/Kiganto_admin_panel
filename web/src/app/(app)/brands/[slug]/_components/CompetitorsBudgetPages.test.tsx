import {
  act as flush,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { BrandFormState } from "../../actions";
import type { BudgetLoad } from "./BudgetData";
import type { BudgetPlan } from "./BudgetModel";
import type { CompetitorsLoad } from "./CompetitorsData";

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label, anchor }: { label: string; anchor: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} data-a={anchor} />
  ),
}));
const loads = vi.hoisted(() => ({ competitors: vi.fn(), budget: vi.fn() }));
vi.mock("./CompetitorsData", () => ({
  WEEKS: 13,
  loadCompetitors: loads.competitors,
}));
vi.mock("./ChannelsData", () => ({
  loadChannels: async () => [],
  loadOwnRow: async () => ({
    meta: 3,
    google: null,
    formats: ["Reel"],
    channels: null,
    posts: 2.5,
  }),
}));
vi.mock("./BudgetData", () => ({ PLAN_LIMIT: 24, loadBudget: loads.budget }));
const { act, sent, answer } = vi.hoisted(() => {
  const sent: FormData[] = [];
  const answer: { now: (v: Record<string, string>) => object } = {
    now: () => ({}),
  };
  return {
    sent,
    answer,
    act: async (_previous: unknown, data: FormData) => {
      sent.push(data);
      return answer.now(Object.fromEntries(data) as Record<string, string>);
    },
  };
});
vi.mock("./CompetitorsActions", () => ({
  saveCompetitor: act,
  setCompetitorArchived: act,
  saveCounts: act,
  saveRecommendation: act,
}));
vi.mock("./BudgetActions", () => ({
  saveBudgetPlan: act,
  approveBudgetPlan: act,
}));
vi.mock("../../actions", () => ({}));
vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: vi.fn(),
  editBlocker: vi.fn(),
}));

import { BudgetTab } from "./Budget";
import { CompetitorsTab } from "./Competitors";

// Fictional (G-13).
const BRAND = { id: "b1", slug: "demo-foods", name: "Demo Foods" };
const V1 = "2026-12-21T05:00:00.123456+00:00";
const V2 = "2026-12-22T05:00:00.123456+00:00";
const RIVAL = {
  id: "c1",
  name: "Rival Snacks",
  website: null,
  meta_page_id: "123456789",
  google_advertiser_id: null,
  notes: null,
  archived_at: null,
  updated_at: V1,
};
const COUNTED = {
  captured_on: "2026-12-14",
  active_ads_meta: 0,
  active_ads_google: null,
  main_formats: ["Reels"],
  channels: null,
  posts_per_week: 4.5,
  differentiators: "Daily reels",
  updated_at: V1,
  by: "Jai T.",
};
const competitors = (over: Partial<CompetitorsLoad> = {}): CompetitorsLoad => ({
  monday: "2026-12-21",
  active: [{ competitor: RIVAL, week: null, earlier: [] }],
  archived: [],
  recommendations: { open: [], closed: [] },
  cut: false,
  mayEdit: true,
  mayCount: true,
  ...over,
});
const PLAN: BudgetPlan = {
  id: "p1",
  month: "2027-01-01",
  total: 10000000,
  splits: [
    { channel: "Meta", share_pct: 70, amount_paise: 7000000, reason: "Sales" },
    {
      channel: "Google",
      share_pct: 30,
      amount_paise: 3000000,
      reason: "Search",
    },
  ],
  status: "draft",
  approved_at: null,
  created_at: V1,
  updated_at: V1,
  added_by: "Isha R.",
  changed_by: "Isha R.",
  approved_by: null,
};
const budget = (over: Partial<BudgetLoad> = {}): BudgetLoad => ({
  plans: [PLAN],
  thisMonth: "2027-01-01",
  cut: false,
  mayEdit: true,
  mayApprove: true,
  ...over,
});
const competitorsTab = (load: CompetitorsLoad | null) => {
  loads.competitors.mockResolvedValue(load);
  return CompetitorsTab({ me: meFor("account_manager"), brand: BRAND });
};
const budgetTab = (load: BudgetLoad | null) => {
  loads.budget.mockResolvedValue(load);
  return BudgetTab({ brand: BRAND });
};
const form = (name: string) =>
  within(document.querySelector(`form[aria-label="${name}"]`) as HTMLElement);
const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });
async function press(button: HTMLElement) {
  const before = sent.length;
  fireEvent.click(button);
  await waitFor(() => expect(sent).toHaveLength(before + 1));
  return Object.fromEntries(sent[before]) as Record<string, string>;
}
const refuse =
  (more: BrandFormState = {}) =>
  (values: Record<string, string>) => ({ error: "Refused", values, ...more });

beforeEach(() => {
  sent.length = 0;
  nav.refresh.mockReset();
  answer.now = refuse();
});
afterEach(cleanup);

describe("the Competitors tab", () => {
  it("says what is not counted, never 0, and keeps a counted 0", async () => {
    const { rerender } = render(await competitorsTab(competitors()));
    const week = () => document.querySelector("[data-week]") as HTMLElement;
    expect(week()).toHaveTextContent("Meta: not counted yet");
    expect(within(week()).getAllByText("Not noted")).toHaveLength(4);
    expect(week().textContent).not.toMatch(/\b0\b/);
    rerender(
      await competitorsTab(
        competitors({
          active: [
            {
              competitor: RIVAL,
              week: COUNTED,
              earlier: [
                COUNTED,
                {
                  ...COUNTED,
                  captured_on: "2026-12-07",
                  active_ads_meta: null,
                  main_formats: null,
                  posts_per_week: null,
                  differentiators: null,
                },
              ],
            },
          ],
        }),
      ),
    );
    expect(week()).toHaveTextContent("Meta: 0");
    expect(week()).toHaveTextContent("Google: not counted yet");
    expect(document.querySelector("[data-counted]")).toHaveTextContent(
      "Jai T.",
    );
    const lines = document.querySelectorAll("[data-competitor] table tbody tr");
    expect(lines[0]).toHaveTextContent("0Not counted4.5");
    expect(lines[1]).toHaveTextContent(/^Mon 7 Dec.*Not counted$/);
  });

  it("links to both ad libraries and has the remark badge", async () => {
    render(await competitorsTab(competitors()));
    const rival = within(
      document.querySelector("[data-competitor]") as HTMLElement,
    );
    expect(
      rival.getByRole("link", { name: /^Meta Ad Library/ }),
    ).toHaveAttribute(
      "href",
      expect.stringContaining("view_all_page_id=123456789"),
    );
    rival.getByRole("link", { name: /^Google Ads Transparency Center/ });
    expect(
      screen.getByRole("button", {
        name: "Remarks on Demo Foods · competitor: Rival Snacks",
      }),
    ).toHaveAttribute("data-a", "competitor:c1");
  });

  it("an archived competitor keeps its links and the badge of its remarks", async () => {
    render(
      await competitorsTab(
        competitors({
          active: [],
          archived: [
            {
              competitor: {
                ...RIVAL,
                website: "https://rival.example",
                archived_at: V2,
              },
              week: null,
              earlier: [],
            },
          ],
        }),
      ),
    );
    const item = document.querySelector<HTMLElement>("[data-competitor=c1]")!;
    expect(item).toHaveAttribute(
      "data-remark-anchor",
      "brand|b1||competitor:c1",
    );
    const inside = within(item);
    expect(inside.getByText("Website").closest("a")).toHaveAttribute(
      "href",
      "https://rival.example/",
    );
    expect(inside.getByText("Meta").closest("a")).not.toBeNull();
    expect(
      item.querySelector('button[aria-label*="competitor: Rival Snacks"]'),
    ).not.toBeNull();
  });

  it("has the brand itself as the first row, with what is known of it", async () => {
    render(await competitorsTab(competitors()));
    const first = screen
      .getByRole("table", { name: "Demo Foods and its competitors" })
      .querySelector("tbody");
    expect(first).toHaveAttribute("data-own-row");
    expect(first).toHaveTextContent("Demo Foods This brand");
    expect(first).toHaveTextContent("Meta: 3Google: not known");
    expect(first).toHaveTextContent("2.5");
  });

  it("offers each form only to who may use it", async () => {
    const { rerender } = render(
      await competitorsTab(competitors({ mayEdit: false })),
    );
    screen.getByLabelText("Count this week: Rival Snacks");
    for (const words of [
      "Add a competitor",
      "Edit",
      "Archive",
      "Add a recommendation",
    ])
      expect(screen.queryByText(words)).toBeNull();
    rerender(
      await competitorsTab(competitors({ mayEdit: false, mayCount: false })),
    );
    expect(document.querySelector("form")).toBeNull();
  });

  it("shows the error, the empty state and recommendations that did not load", async () => {
    render(await competitorsTab(null));
    screen.getByRole("alert");
    cleanup();
    render(
      await competitorsTab(competitors({ active: [], recommendations: null })),
    );
    screen.getByRole("heading", { name: "No competitors yet" });
    screen.getByText(/^The recommendations could not be loaded/);
    expect(screen.queryByText(/^Nothing open/)).toBeNull();
  });

  it("keeps what was typed and ticked after a refused count", async () => {
    render(await competitorsTab(competitors()));
    const counts = form("Count this week for Rival Snacks");
    change(counts.getByLabelText("Active Meta ads"), "12");
    fireEvent.click(counts.getByLabelText("Reels"));
    const values = await press(counts.getByText("Save this week"));
    expect(values).toMatchObject({
      seen: "",
      active_ads_meta: "12",
      active_ads_google: "",
      "format:Reels": "on",
    });
    await counts.findByText("Refused");
    expect(counts.getByLabelText("Active Meta ads")).toHaveValue("12");
    expect(counts.getByLabelText("Reels")).toBeChecked();
    expect(counts.getByLabelText("Static")).not.toBeChecked();
  });

  it("an open count form keeps the version it was filled from", async () => {
    const { rerender } = render(await competitorsTab(competitors()));
    const counts = form("Count this week for Rival Snacks");
    change(counts.getByLabelText("Active Meta ads"), "12");
    rerender(
      await competitorsTab(
        competitors({
          active: [
            {
              competitor: RIVAL,
              week: { ...COUNTED, active_ads_meta: 9, updated_at: V2 },
              earlier: [],
            },
          ],
        }),
      ),
    );
    expect((await press(counts.getByText("Save this week"))).seen).toBe("");
    fireEvent.click(counts.getByText("Load the new values"));
    const fresh = form("Count this week for Rival Snacks");
    expect(fresh.getByLabelText("Active Meta ads")).toHaveValue("9");
    expect((await press(fresh.getByText("Save this week"))).seen).toBe(V2);
  });

  it("a form of last week loads the new week before it can be saved (L-3)", async () => {
    const { rerender } = render(await competitorsTab(competitors()));
    const old = form("Count this week for Rival Snacks");
    change(old.getByLabelText("Active Meta ads"), "12");
    // Nothing is counted in either week, so only the Monday differs.
    rerender(await competitorsTab(competitors({ monday: "2026-12-28" })));
    expect(old.getByLabelText("Active Meta ads")).toHaveValue("12");
    expect((await press(old.getByText("Save this week"))).week).toBe(
      "2026-12-21",
    );
    fireEvent.click(old.getByText("Load the new values"));
    const fresh = form("Count this week for Rival Snacks");
    fresh.getByText(/^For the week of Mon 28 Dec/);
    expect((await press(fresh.getByText("Save this week"))).week).toBe(
      "2026-12-28",
    );
  });

  it("breaks a very long word in the line that opens a form (L-4)", async () => {
    render(await competitorsTab(competitors()));
    expect(screen.getByText("Edit")).toHaveClass("break-words", "max-w-full");
  });

  it("says where a recommendation went when it is done", async () => {
    render(
      await competitorsTab(
        competitors({
          recommendations: {
            open: [
              {
                id: "r1",
                text: "More reels",
                source: null,
                status: "open",
                created_at: V1,
                updated_at: V1,
                by: null,
              },
            ],
            closed: [],
          },
        }),
      ),
    );
    const update = form("Update the recommendation");
    change(update.getByLabelText("Status"), "done");
    answer.now = () => ({ saved: true });
    expect(await press(update.getByText("Save recommendation"))).toMatchObject({
      seen: V1,
      status: "done",
    });
    await screen.findByText(/^Saved as done\. It is under/);
    expect(
      screen.getByRole("heading", { name: "Recommendations" }),
    ).toHaveFocus();
  });
});

describe("the Budget plan tab", () => {
  it("shows the split in rupees, the reasons and who approved", async () => {
    const { rerender } = render(await budgetTab(budget()));
    const item = () =>
      document.querySelector("[data-budget-plan]") as HTMLElement;
    expect(item()).toHaveTextContent("January 2027Draft₹1,00,000");
    expect(item()).toHaveTextContent("Meta70%₹70,000Sales");
    expect(item()).toHaveTextContent("Not approved");
    rerender(
      await budgetTab(
        budget({
          plans: [
            {
              ...PLAN,
              status: "approved",
              approved_at: V2,
              approved_by: "Dev M.",
            },
          ],
        }),
      ),
    );
    expect(item()).toHaveTextContent(/Approved Tue 22 Dec.* by Dev M\./);
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  });

  it("says when this month has no plan, and offers forms only to who may", async () => {
    render(
      await budgetTab(
        budget({ thisMonth: "2027-02-01", mayEdit: false, mayApprove: false }),
      ),
    );
    screen.getByText("There is no plan for February 2027 yet.");
    expect(document.querySelector("form")).toBeNull();
    cleanup();
    render(await budgetTab(budget({ plans: [] })));
    screen.getByRole("heading", { name: "No budget plan yet" });
    cleanup();
    render(await budgetTab(null));
    screen.getByRole("alert");
  });

  it("a half-typed plan stays when a plan for this month appears", async () => {
    const { rerender } = render(await budgetTab(budget({ plans: [] })));
    const total = screen.getByLabelText("Budget for the month (₹)");
    fireEvent.focusIn(total);
    fireEvent.input(total, { target: { value: "90000" } });
    rerender(await budgetTab(budget()));
    expect(screen.getByDisplayValue("90000")).toBeInTheDocument();
    expect(
      screen.getByText(/There is a plan for .* now\. What you typed/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Leave it/ }));
    expect(screen.queryByDisplayValue("90000")).toBeNull();
  });

  it("adds up the shares and shows the amounts while a plan is typed", async () => {
    render(await budgetTab(budget({ plans: [] })));
    const add = form("Add a plan");
    change(add.getByLabelText("Budget for the month (₹)"), "1,00,000");
    const shares = add.getAllByLabelText("Share (%)");
    change(shares[0], "70");
    add.getByText("The shares add up to 70%. They must make 100%.");
    expect(add.queryByText(/for the month$/)).toBeNull();
    change(shares[1], "30");
    add.getByText("The shares add up to 100%.");
    add.getByText("₹70,000 for the month");
    add.getByText("₹30,000 for the month");
  });

  it("saves the month that stands in the field, also when it was typed before the page was ready", async () => {
    render(await budgetTab(budget({ plans: [] })));
    const add = form("Add a plan");
    const month = add.getByLabelText("Month") as HTMLInputElement;
    // As a browser does it before React listens: a value, and nobody is told.
    month.value = "2031-01";
    change(add.getByLabelText("Budget for the month (₹)"), "1000");
    expect(month).toHaveValue("2031-01");
    await press(add.getByText("Add plan"));
    expect(sent[0].get("month")).toBe("2031-01");
  });

  it("keeps every row after a refusal, with the mistake at its own row", async () => {
    render(await budgetTab(budget({ plans: [] })));
    const add = form("Add a plan");
    change(add.getByLabelText("Budget for the month (₹)"), "1000");
    fireEvent.click(add.getByText("Add a channel"));
    fireEvent.click(add.getByLabelText("Remove channel 1, Meta"));
    expect(add.getByText("Add a channel").closest("button")).toHaveFocus();
    const [, third] = add.getAllByLabelText("Channel");
    change(third, "YouTube");
    answer.now = (values) => ({
      fields: { "share-made1": "Enter a share" },
      values,
    });
    await press(add.getByText("Add plan"));
    expect(sent[0].getAll("channel")).toEqual(["Google", "YouTube"]);
    await add.findByText("Enter a share");
    const [google, youtube] = add.getAllByLabelText("Share (%)");
    expect(google).not.toHaveAttribute("aria-invalid");
    expect(youtube).toHaveAttribute("aria-invalid", "true");
    expect(add.getAllByLabelText("Channel")[1]).toHaveValue("YouTube");
  });

  it("an open form keeps the version it was filled from", async () => {
    const { rerender } = render(await budgetTab(budget()));
    const edit = form("Change the plan");
    change(edit.getAllByLabelText("Why this share")[0], "My reason");
    rerender(
      await budgetTab(
        budget({ plans: [{ ...PLAN, total: 20000000, updated_at: V2 }] }),
      ),
    );
    expect((await press(edit.getByText("Save plan"))).seen).toBe(V1);
    expect(edit.getAllByLabelText("Why this share")[0]).toHaveValue(
      "My reason",
    );
    expect(edit.getByLabelText("Budget for the month (₹)")).toHaveValue(
      "100000",
    );
  });

  it("cannot be saved while the new values load (M-1)", async () => {
    const { rerender } = render(await budgetTab(budget()));
    const newer = await budgetTab(
      budget({ plans: [{ ...PLAN, total: 20000000, updated_at: V2 }] }),
    );
    // The new plan comes with the refresh, once `arrive` is called.
    let arrive = () => {};
    nav.refresh.mockImplementation(async () => {
      await new Promise<void>((resolve) => (arrive = resolve));
      rerender(newer);
    });
    const save = () => form("Change the plan").getByText("Save plan");
    answer.now = refuse({ stale: true });
    await press(save());
    fireEvent.click(await screen.findByText("Load the new values"));
    await waitFor(() => expect(save()).toBeDisabled());
    fireEvent.click(save());
    expect(sent).toHaveLength(1);
    await flush(async () => arrive());
    await waitFor(() => expect(save()).toBeEnabled());
    expect(
      form("Change the plan").getByLabelText("Budget for the month (₹)"),
    ).toHaveValue("200000");
    expect((await press(save())).seen).toBe(V2);
  });

  it("approves only the plan the person has read", async () => {
    const { rerender } = render(await budgetTab(budget()));
    const button = () =>
      screen.queryByRole("button", {
        name: "Approve the plan for January 2027",
      });
    expect((await press(button()!)).seen).toBe(V1);
    // Somebody changes the plan while this page is open.
    rerender(
      await budgetTab(
        budget({ plans: [{ ...PLAN, total: 90000000, updated_at: V2 }] }),
      ),
    );
    expect(button()).toBeNull();
    fireEvent.click(screen.getByText("I have read the changed plan"));
    answer.now = () => ({ saved: true });
    expect((await press(button()!)).seen).toBe(V2);
    await screen.findByText("The plan for January 2027 is approved.");
  });
});
