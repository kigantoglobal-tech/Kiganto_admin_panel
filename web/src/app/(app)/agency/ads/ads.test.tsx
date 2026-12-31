import {
  act as flush,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Account, AccountState, Row, Total } from "./_lib/model";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const requireMe = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-me", () => ({ requireMe }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));
vi.mock("@/components/layout/PageBar", () => ({ PageBar: () => null }));
const badges = vi.hoisted(() => ({ now: new Map() }));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => badges.now,
}));
const load = vi.hoisted(() => ({
  loadAccounts: vi.fn(),
  loadAccount: vi.fn(),
  loadToday: vi.fn(),
  loadLinks: vi.fn(),
  loadAsked: vi.fn(),
  loadReplacementDue: vi.fn(),
  loadDays: vi.fn(),
  loadCampaigns: vi.fn(),
  loadAds: vi.fn(),
  loadStudioItems: vi.fn(),
  loadChanges: vi.fn(),
  loadChecks: vi.fn(),
  loadOwners: vi.fn(),
  loadBrands: vi.fn(),
  loadBrandRights: vi.fn(),
}));
vi.mock("./_lib/data", () => ({
  ...load,
  AD_LIMIT: 100,
  CAMPAIGN_LIMIT: 200,
  LOG_LIMIT: 50,
  CHECK_LIMIT: 13,
}));
const daily = vi.hoisted(() => ({ loadDailySetup: vi.fn() }));
vi.mock("@/app/(app)/reports/_lib/data", () => daily);
const { act, sent, answer } = vi.hoisted(() => {
  const sent: Record<string, string>[] = [];
  const answer: { now: object } = { now: {} };
  return {
    sent,
    answer,
    act: async (_previous: unknown, data: FormData) => {
      sent.push(Object.fromEntries(data) as Record<string, string>);
      return answer.now;
    },
  };
});
vi.mock("./actions", () => ({
  addAccount: act,
  saveDetails: act,
  saveLimits: act,
  setAccountArchived: act,
  saveCampaign: act,
  saveStudioLink: act,
  addChange: act,
  saveChange: act,
  addCheck: act,
  askStudio: act,
}));
vi.mock("@/app/(app)/brands/actions", () => ({}));
vi.mock("@/app/(app)/handoffs/actions", () => ({
  requestHandoff: act,
  moveHandoff: act,
}));
vi.mock("@/app/(app)/tasks/_lib/data", () => ({
  loadFormOptions: async () => ({
    departments: [
      { id: "d0000000-0000-4000-8000-000000000001", label: "Studio" },
      { id: "d0000000-0000-4000-8000-000000000002", label: "Performance ads" },
    ],
    people: [],
    brands: [
      { id: "b0000000-0000-4000-8000-000000000001", label: "Demo Foods" },
    ],
  }),
}));
vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: vi.fn(),
  editBlocker: vi.fn(),
}));

import { AdsTab } from "@/app/(app)/brands/[slug]/_components/Ads";
import AdAccountPage from "./[id]/page";
import NewHandoffPage from "@/app/(app)/handoffs/new/page";
import { DetailsForm, LimitsForm } from "./_components/forms";
import { DETAILS, LIMITS, versionOf } from "./_lib/model";
import NewAdAccountPage from "./new/page";
import GoogleAdsPage from "./google/page";
import MetaAdsPage from "./meta/page";
import AdsPage from "./page";
import { ofText } from "./_components/board";
import { type DayNumbers, nowOf } from "./_lib/today";

// Fictional (G-13).
const ID = "54000000-0000-4000-8000-000000000001";
const BRAND = "b0000000-0000-4000-8000-000000000001";
const ITEM = "e0000000-0000-4000-8000-000000000001";
const STUDIO = "d0000000-0000-4000-8000-000000000001";
const account = (over: Partial<Account> = {}): Account => ({
  id: ID,
  brand_id: BRAND,
  platform: "meta",
  external_id: "123456789",
  name: "Demo Foods India",
  currency: "INR",
  time_zone: "Asia/Kolkata",
  connection_status: "connected",
  objective: "sales",
  daily_cap: 1000000,
  monthly_budget: 31000000,
  roas_floor: 2,
  cpl_target: null,
  cpa_target: 50000,
  owner_id: null,
  last_synced_at: "2026-12-26T06:00:00Z",
  last_error: null,
  history_read_at: "2026-12-01T00:00:00Z",
  archived_at: null,
  brand: { slug: "demo-foods", name: "Demo Foods" },
  owner: null,
  ...over,
});
const state = (over: Partial<AccountState> = {}): AccountState => ({
  ad_account_id: ID,
  today: "2026-12-26",
  last_day: "2026-12-25",
  fresh: true,
  up_to_date: true,
  spend_today: 850000,
  spend_at: "2026-12-26T06:00:00Z",
  cap_pct: 85,
  cap_state: "near",
  budget: 31000000,
  budget_from: "account",
  plan_amount: null,
  platform_accounts: 1,
  month_spend: 19750000,
  pace_days: 25,
  pace_pct: 79,
  pace_state: "slow",
  needs_check: true,
  last_check_on: "2026-12-15",
  next_check_on: "2026-12-22",
  ...over,
});
const total = (over: Partial<Total> = {}): Total => ({
  ad_account_id: ID,
  campaign_id: null,
  period: "last_7",
  first_day: "2026-12-19",
  last_day: "2026-12-25",
  complete: true,
  spend: 1000000,
  impressions: 100000,
  clicks: 1000,
  results: 14,
  leads: 3,
  purchases: 14,
  revenue: 1400000,
  ...over,
});
const row = (over: Partial<Row> = {}): Row => ({
  account: account(),
  state: state(),
  total: total(),
  ...over,
});
const TODAY: DayNumbers = {
  ad_account_id: ID,
  date: "2026-12-26",
  spend: 850000,
  impressions: 50000,
  clicks: 1000,
  results: 10,
  leads: 0,
  purchases: 10,
  revenue: 1700000,
};
const LONG = `Sale${"w".repeat(90)}`;
const CHANGE = {
  id: "c1",
  campaign_id: null,
  campaign: null,
  change: "Budget +10%",
  reason: "ROAS held",
  expected_effect: "More orders by Friday",
  result: null,
  at: "2026-12-22T05:00:00Z",
  updated_at: "v1",
  changed_by: "me",
  by: "Vik F.",
};
const me = (role: string) =>
  requireMe.mockResolvedValue({ role, person: { id: "me" } });
const query = (q: Record<string, string> = {}) => ({
  searchParams: Promise.resolve(q),
});
const list = async (q: Record<string, string> = {}) =>
  render(await AdsPage(query(q)));
const one = async (q: Record<string, string> = {}, id = ID) =>
  render(await AdAccountPage({ params: Promise.resolve({ id }), ...query(q) }));
const text = (selector: string) =>
  document.querySelector(selector)?.textContent ?? "";

beforeEach(() => {
  me("team_lead");
  badges.now = new Map();
  sent.length = 0;
  answer.now = {};
  load.loadAccounts.mockResolvedValue([row()]);
  load.loadAccount.mockResolvedValue({
    account: account(),
    state: state(),
    totals: [total()],
    alerts: [],
    writes: true,
    limits: true,
  });
  // Read today, 8,500 for 17,000 in 10 sales; the last 7 days as in total().
  load.loadToday.mockImplementation(async (rows: Row[]) =>
    rows
      .filter((r) => !r.account.archived_at)
      .map((r) => nowOf(r, TODAY, total())),
  );
  load.loadLinks.mockResolvedValue([
    { id: "l1", kind: "website", label: null, url: "https://demo.test" },
  ]);
  load.loadAsked.mockResolvedValue(new Map());
  load.loadReplacementDue.mockResolvedValue(null);
  daily.loadDailySetup.mockResolvedValue({
    time: "10:30",
    recipients: [
      { contact_id: "c1", name: "A", channel: "email" },
      { contact_id: "c1", name: "A", channel: "whatsapp" },
      { contact_id: "c2", name: "B", channel: "email" },
    ],
    hasNumbers: true,
  });
  load.loadDays.mockResolvedValue([
    { ad_account_id: ID, date: "2026-12-25", spend: 100000 },
    { ad_account_id: ID, date: "2026-12-23", spend: 50000 },
  ]);
  load.loadCampaigns.mockResolvedValue({
    rows: [
      {
        id: "k1",
        external_id: "77",
        name: "<img src=x onerror=alert(1)>",
        status: "ACTIVE",
        planned_launch_on: null,
        launched_on: null,
        priority: true,
        sums: total(),
      },
      {
        id: "k2",
        external_id: "78",
        name: LONG,
        status: "PAUSED",
        planned_launch_on: "2027-01-05",
        launched_on: null,
        priority: false,
        sums: null,
      },
    ],
    cut: false,
  });
  load.loadAds.mockResolvedValue({
    rows: [
      {
        id: "d1",
        external_ad_id: "9",
        name: "Soup reel",
        format: "video",
        status: "active",
        spend_28d: 5000,
        results_28d: 2,
        ctr_28d: 1.234,
        frequency_7d: 3.6,
        ctr_change_pct: -41.4,
        fatigued: true,
        studio_item_id: null,
        studio_item: null,
      },
    ],
    cut: false,
  });
  load.loadChanges.mockResolvedValue({ rows: [CHANGE], cut: false });
  load.loadChecks.mockResolvedValue([
    {
      id: "t1",
      checked_on: "2026-12-15",
      pixel_ok: true,
      capi_ok: false,
      events_ok: null,
      notes: "No value sent",
      by: "Vik F.",
    },
  ]);
  load.loadStudioItems.mockResolvedValue([
    { id: ITEM, label: "Soup reel edit, due Mon 14 Dec" },
  ]);
  load.loadOwners.mockResolvedValue([{ id: "p1", label: "Vik F." }]);
  load.loadBrands.mockResolvedValue([{ id: BRAND, label: "Demo Foods" }]);
  load.loadBrandRights.mockResolvedValue({ writes: true, limits: true });
});
afterEach(cleanup);

describe("/agency/ads", () => {
  it("shows the cap, the pace and the ratios, each with its number", async () => {
    await list();
    expect(text("[data-cap]")).toContain("₹8,500 of ₹10,000");
    expect(text("[data-cap]")).toContain("85% of the cap: near the cap");
    expect(text("[data-pace]")).toContain("₹1,97,500 of ₹3,10,000");
    expect(text("[data-pace]")).toContain(
      "79% of its pace to Fri 25 Dec: too slow",
    );
    const table = within(screen.getByRole("region", { name: "Ad accounts" }));
    expect(table.getByText("1.40×")).toHaveClass("text-status-critical"); // under the floor of 2.00
    expect(table.getByText("₹714.29")).toHaveClass("text-status-critical"); // over the target of ₹500
    // Said in words too, not by the colour alone.
    expect(table.getByText("under the floor of 2.00×")).toBeInTheDocument();
    expect(table.getByText("over the target of ₹500")).toBeInTheDocument();
    expect(table.getByText("1.00%")).toBeInTheDocument();
    expect(text("[data-last-sync=meta]")).toBe(
      "Meta: last read Sat 26 Dec, 11:30 am.",
    );
  });

  it("says what is missing, and shows no 0 for it", async () => {
    load.loadAccounts.mockResolvedValue([
      row({
        account: account({
          id: "a-wait",
          name: null,
          connection_status: "request_sent",
          last_synced_at: null,
          history_read_at: null,
        }),
        state: state({
          spend_today: null,
          cap_pct: null,
          cap_state: null,
          month_spend: null,
          fresh: false,
          last_day: null,
        }),
        total: total({ complete: false, spend: null, clicks: null }),
      }),
      row({
        account: account({ id: "a-old" }),
        state: state({
          fresh: false,
          up_to_date: false,
          spend_today: null,
          cap_pct: null,
          month_spend: null,
          last_day: "2026-12-22",
        }),
        total: total({ complete: false, spend: null, clicks: null }),
      }),
      row({
        account: account({ id: "a-usd", currency: "USD" }),
        state: state({
          spend_today: null,
          cap_pct: null,
          month_spend: null,
          budget: null,
        }),
        total: total({ spend: null, revenue: null }),
      }),
    ]);
    await list();
    const wait = text("[data-ad-account=a-wait]");
    expect(wait).toContain("Waiting for access. Nothing read yet");
    expect(wait).toContain("Meta 123456789");
    const old = text("[data-ad-account=a-old]");
    expect(old).toContain("Last read Sat 26 Dec, 11:30 am. Figures may be old");
    expect(old).toContain("Not read yet today");
    expect(old).toContain("Data incomplete, read to Tue 22 Dec");
    expect(text("[data-ad-account=a-usd]")).toContain(
      "Not shown: the account is in USD",
    );
    for (const part of [wait, old, text("[data-ad-account=a-usd]")])
      expect(part).not.toMatch(/₹0(?!\d)|\b0%/);
    // Two currencies, two lines; the incomplete ones are counted out.
    expect(text('[data-group="meta:INR"]')).toContain("0 of 2");
    expect(text('[data-group="meta:USD"]')).toContain("Not shown, in USD");
  });

  it("filters by platform, brand, alerts, late and archived", async () => {
    load.loadAccounts.mockResolvedValue([
      row({ account: account({ id: "a1" }) }),
      row({
        account: account({
          id: "a2",
          platform: "google",
          brand_id: "54000000-0000-4000-8000-0000000000b2",
        }),
      }),
      row({ account: account({ id: "a3" }), state: state({ fresh: false }) }),
      row({
        account: account({ id: "a4", archived_at: "2026-12-01T00:00:00Z" }),
      }),
    ]);
    badges.now = new Map([
      ["a1", { recordId: "a1", open: 1, severity: "high" }],
    ]);
    const shown = async (q: Record<string, string>) => {
      await list(q);
      const ids = [...document.querySelectorAll("[data-ad-account]")].map((e) =>
        e.getAttribute("data-ad-account"),
      );
      cleanup();
      return ids.join(" ");
    };
    expect(await shown({})).toBe("a1 a2 a3");
    expect(await shown({ platform: "google" })).toBe("a2");
    expect(await shown({ brand: BRAND })).toBe("a1 a3");
    expect(await shown({ show: "alerts" })).toBe("a1");
    expect(await shown({ show: "late" })).toBe("a3");
    expect(await shown({ show: "archived" })).toBe("a4");
    expect(await shown({ platform: "google", show: "alerts" })).toBe("");
    expect(load.loadAccounts).toHaveBeenLastCalledWith("last_7");
    await shown({ period: "month" });
    expect(load.loadAccounts).toHaveBeenLastCalledWith("month");
  });

  it("no access, nothing to show, and an error are three different things", async () => {
    me("finance");
    load.loadAccounts.mockClear();
    await list();
    expect(load.loadAccounts).not.toHaveBeenCalled();
    expect(screen.queryByRole("table")).toBeNull();
    cleanup();
    me("account_manager");
    load.loadAccounts.mockResolvedValue([]);
    await list();
    expect(screen.getByText("No ad accounts")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Add an ad account" }),
    ).toBeNull();
    cleanup();
    load.loadAccounts.mockResolvedValue(null);
    await list();
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
  });
});

describe("today, on top of /agency/ads", () => {
  const google = (over: Partial<Account> = {}) =>
    account({
      id: "g1",
      platform: "google",
      external_id: "1234567890",
      name: "Demo Foods Search",
      ...over,
    });
  const figure = (label: string) =>
    within(screen.getByRole("group", { name: "Ads today" })).getByText(label)
      .parentElement?.textContent;

  it("adds up the money of both platforms, and only that", async () => {
    load.loadAccounts.mockResolvedValue([row(), row({ account: google() })]);
    await list();
    expect(figure("Spend today")).toContain("₹17,000");
    expect(figure("of daily caps (₹20,000)")).toContain("85%");
    expect(figure("Results, Meta")).toContain("10");
    expect(figure("Results, Google Ads")).toContain("10");
    expect(figure("ROAS, Meta")).toContain("2.00×");
    expect(screen.queryByText("20", { exact: true })).toBeNull();
    const line = text(`[data-brand-today="${BRAND}"]`);
    expect(line).toContain("Demo Foods");
    expect(line).toContain("Near cap");
    expect(line).toContain("Meta 10");
    expect(line).toContain("Google 10");
  });

  it("an account nobody read is counted out and said, never a 0", async () => {
    load.loadAccounts.mockResolvedValue([
      row({ state: state({ cap_state: null }) }),
      row({ account: google(), state: state({ fresh: false }) }),
    ]);
    await list();
    expect(figure("Spend today")).toContain("₹8,500");
    expect(figure("Spend today")).toContain("1 of 2 accounts not read today");
    expect(figure("Results, Google Ads")).toContain("Not read today");
    // Low over 7 days (1.40 under 2.00) comes before "not read".
    expect(text(`[data-brand-today="${BRAND}"]`)).toContain("Low ROAS");
    expect(
      document.querySelector('[data-bar="2026-12-26"][data-value="0"]'),
    ).toBeNull();
  });

  it("the spend of a brand near its cap says that one of its accounts was not read", async () => {
    load.loadAccounts.mockResolvedValue([
      row({ state: state({ cap_state: "near" }) }),
      row({ account: account({ id: "a2" }), state: state({ fresh: false }) }),
    ]);
    await list();
    const line = text(`[data-brand-today="${BRAND}"]`);
    expect(line).toContain("Near cap");
    expect(line).toContain("1 of 2 accounts not read today");
    expect(line).toContain("1 of 2 not read");
    expect(text("[data-platform-tile=meta]")).toContain(
      "1 of 2 accounts not read today",
    );
    expect(figure("Spend today")).toContain("Demo Foods (Meta)");
  });

  it("numbers that could not be loaded are not None yet, and sales and leads share no cost", async () => {
    load.loadAccounts.mockResolvedValue([row()]);
    load.loadToday.mockImplementation(async (rows: Row[]) =>
      rows.map((r) => nowOf(r, "failed", null)),
    );
    await list();
    expect(figure("Spend today")).toContain("₹8,500");
    expect(figure("Results, Meta")).toContain("Could not be loaded");
    expect(figure("ROAS, Meta")).toContain("Could not be loaded");
    expect(document.body).not.toHaveTextContent("None yet");
    cleanup();
    load.loadToday.mockImplementation(async (rows: Row[]) =>
      rows.map((r) => nowOf(r, TODAY, total())),
    );
    load.loadAccounts.mockResolvedValue([
      row(),
      row({ account: account({ id: "a2", objective: "leads" }) }),
    ]);
    render(await MetaAdsPage(query({})));
    expect(
      screen.getByRole("group", { name: "Meta Ads today" }),
    ).toHaveTextContent(/Objectives differ\s*Cost per result/);
  });

  it("a brand's name opens it below the table, with its links and its accounts", async () => {
    const OTHER = "54000000-0000-4000-8000-0000000000b2";
    load.loadAccounts.mockResolvedValue([
      row(),
      row({
        account: google({
          brand_id: OTHER,
          brand: { slug: "test-threads", name: "Test Threads" },
        }),
      }),
    ]);
    await list();
    const opened = () => document.querySelector("#ads-brand h2")?.textContent;
    expect(opened()).toBe("Demo Foods");
    const link = document.querySelector(`[data-brand-today="${OTHER}"] th a`);
    expect(link).toHaveAttribute("href", `/agency/ads?open=${OTHER}#ads-brand`);
    cleanup();
    await list({ open: OTHER, period: "month" });
    expect(opened()).toBe("Test Threads");
    expect(load.loadDays).toHaveBeenLastCalledWith(
      ["g1"],
      expect.any(String),
      expect.any(String),
    );
    expect(
      screen.getByRole("list", { name: "Links of Test Threads" }),
    ).toBeInTheDocument();
    expect(
      document.querySelector(`[data-brand-today="${BRAND}"] th a`),
    ).toHaveAttribute(
      "href",
      `/agency/ads?period=month&open=${BRAND}#ads-brand`,
    );
  });

  it("the page of one platform: only its accounts, what to do about each, search and tabs", async () => {
    load.loadAccounts.mockResolvedValue([
      row(),
      row({
        account: account({
          id: "a2",
          external_id: "987654321",
          name: "Second",
          objective: "leads",
          connection_status: "payment_issue",
        }),
      }),
      row({ account: google() }),
      row({ account: account({ id: "a4", archived_at: "2026-12-01" }) }),
    ]);
    const shown = async (q: Record<string, string> = {}) => {
      cleanup();
      render(await MetaAdsPage(query(q)));
      return [...document.querySelectorAll("[data-account-today]")]
        .map((e) => e.getAttribute("data-account-today"))
        .join(" ");
    };
    expect(await shown()).toBe(`${ID} a2`);
    const broken = within(
      document.querySelector<HTMLElement>('[data-account-today="a2"]')!,
    );
    expect(
      broken.getByRole("link", { name: "Raise a client issue for Demo Foods" }),
    ).toHaveAttribute("href", "/brands/demo-foods#issues");
    expect(broken.getAllByText("Not read today").length).toBeGreaterThan(0);
    expect(
      broken.getByRole("link", { name: /^Open Ads Manager/ }),
    ).toHaveAttribute("href", expect.stringContaining("act=987654321"));
    expect(text("[data-count=ads-to-fix]")).toContain("1");
    expect(
      screen.queryByRole("button", { name: /reconnect|pause/i }),
    ).toBeNull();
    expect(await shown({ show: "fix" })).toBe("a2");
    expect(await shown({ show: "sales" })).toBe(ID);
    expect(await shown({ q: "act_98765" })).toBe("a2");
    expect(await shown({ q: "demo" })).toBe(`${ID} a2`);
    expect(await shown({ q: "nobody" })).toBe("");
    cleanup();
    render(await GoogleAdsPage(query({ q: "123-456" })));
    expect(document.querySelectorAll("[data-account-today]")).toHaveLength(1);
    cleanup();
    me("finance");
    load.loadAccounts.mockClear();
    render(await MetaAdsPage(query()));
    expect(load.loadAccounts).not.toHaveBeenCalled();
  });
});

describe("/agency/ads/[id]", () => {
  it("links each Meta campaign to itself in Ads Manager; Google has no such link", async () => {
    await one();
    const link = screen.getByRole("link", {
      name: "Open <img src=x onerror=alert(1)> in Ads Manager (opens in a new tab)",
    });
    expect(link).toHaveAttribute(
      "href",
      "https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=123456789&selected_campaign_ids=77",
    );
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    cleanup();
    const loaded = await load.loadAccount();
    load.loadAccount.mockResolvedValue({
      ...loaded,
      account: account({ platform: "google", external_id: "1234567890" }),
    });
    await one();
    expect(screen.queryByRole("link", { name: /in Ads Manager/ })).toBeNull();
  });

  it("an alert is said here, with its remarks, and leads to its window", async () => {
    const loaded = await load.loadAccount();
    load.loadAccount.mockResolvedValue({
      ...loaded,
      alerts: [
        {
          id: "e1",
          title: "Daily cap reached: Meta",
          detail: "Today's spend is at 100% of the daily cap.",
          severity: "high",
          state: "open",
          first_seen_at: "2026-12-26T06:00:00Z",
        },
      ],
    });
    await one();
    const list = within(
      screen.getByRole("region", { name: "Alerts on this account" }),
    );
    expect(list.getByText("Daily cap reached: Meta")).toBeInTheDocument();
    expect(list.getByRole("link").getAttribute("href")).toMatch(
      /^[/]agency[/]ads[/][0-9a-f-]+[?]alert=e1$/,
    );
    expect(
      list.getByRole("button", {
        name: "Remarks on Alert: Daily cap reached: Meta",
      }),
    ).toBeInTheDocument();
  });

  it("says that the last days are not final, and tells each launch plan apart", async () => {
    await one();
    expect(text("[data-late-note]")).toContain("up to 7 days later at Meta");
    expect(
      [...document.querySelectorAll("summary[aria-label]")].map((e) =>
        e.getAttribute("aria-label"),
      ),
    ).toEqual([
      "Studio item: Soup reel",
      "Launch plan: <img src=x onerror=alert(1)>",
      `Launch plan: ${LONG}`,
      "Change this entry: change of Tue 22 Dec",
    ]);
  });

  it("an ad is linked to the Studio item it was made from", async () => {
    await one();
    expect(load.loadStudioItems).toHaveBeenCalledWith(BRAND);
    const table = within(
      screen.getByRole("region", { name: "Ads", hidden: true }),
    );
    expect(table.getByText("Not linked to a Studio item")).toBeInTheDocument();
    const form = within(
      table.getByRole("form", {
        name: "Studio item of Soup reel",
        hidden: true,
      }),
    );
    expect(form.getByLabelText("Made from")).toHaveValue("");
    expect(
      form.getByRole("option", { name: /^Soup reel edit/, hidden: true }),
    ).toHaveValue(ITEM);
    cleanup();

    const ad = (await load.loadAds()).rows[0];
    load.loadAds.mockResolvedValue({
      rows: [
        {
          ...ad,
          studio_item_id: ITEM,
          studio_item: { id: ITEM, title: "Soup reel edit" },
        },
        { ...ad, id: "d2", name: "Rice reel", studio_item_id: STUDIO },
      ],
      cut: false,
    });
    await one();
    expect(
      screen.getByRole("link", { name: "Soup reel edit" }),
    ).toHaveAttribute("href", `/studio/${ITEM}`);
    // One the person may not read is said to be hidden, and stays chosen.
    expect(
      screen.getByText("Made from a Studio item hidden from you"),
    ).toBeInTheDocument();
    const hidden = within(
      screen.getByRole("form", {
        name: "Studio item of Rice reel",
        hidden: true,
      }),
    );
    expect(hidden.getByLabelText("Made from")).toHaveValue(STUDIO);
  });

  it("who may not write reads the link and gets no form", async () => {
    const loaded = await load.loadAccount();
    load.loadAccount.mockResolvedValue({
      ...loaded,
      writes: false,
      limits: false,
    });
    await one();
    expect(screen.getByText("Not linked to a Studio item")).toBeInTheDocument();
    expect(
      screen.queryByRole("form", { name: /^Studio item of/, hidden: true }),
    ).toBeNull();
    expect(load.loadStudioItems).not.toHaveBeenCalled();
  });

  it("Google Ads: says which account to choose there", async () => {
    const loaded = await load.loadAccount();
    load.loadAccount.mockResolvedValue({
      ...loaded,
      account: account({ platform: "google", external_id: "1234567890" }),
    });
    await one();
    expect(
      screen.getByRole("link", { name: /^Open Google Ads/ }),
    ).toHaveAttribute("href", "https://ads.google.com/");
    expect(screen.getByText(/Choose 123-456-7890 there/)).toBeInTheDocument();
  });

  it("a tired ad is asked for at Studio from its row, with the day it is needed by", async () => {
    await one();
    const form = screen.getByRole("form", {
      name: "Ask Studio to replace Soup reel",
      hidden: true,
    });
    fireEvent.change(within(form).getByLabelText("Needed by"), {
      target: { value: "2999-01-08" },
    });
    answer.now = { saved: true };
    await flush(async () => {
      fireEvent.submit(form);
    });
    expect(sent[0]).toMatchObject({
      ad_creative_id: "d1",
      brand_id: BRAND,
      due_on: "2999-01-08",
    });
    expect(
      screen.getByText(/^Studio is asked to replace Soup reel/),
    ).toBeInTheDocument();
  });

  it("fills in the day of the settings, and nothing when it is not known", async () => {
    const day = () =>
      within(
        screen.getByRole("form", {
          name: "Ask Studio to replace Soup reel",
          hidden: true,
        }),
      ).getByLabelText("Needed by");
    load.loadReplacementDue.mockResolvedValue("2999-01-06");
    await one();
    expect(day()).toHaveValue("2999-01-06");
    expect(day()).toHaveAccessibleDescription(/You can choose another day/);
    // Another day stays the person's to say, also after a no.
    fireEvent.change(day(), { target: { value: "2999-01-03" } });
    answer.now = {
      error: "Not saved.",
      values: { due_on: "2999-01-03" },
    };
    await flush(async () => {
      fireEvent.submit(day().closest("form")!);
    });
    expect(sent[0]).toMatchObject({ due_on: "2999-01-03" });
    expect(day()).toHaveValue("2999-01-03");
    cleanup();
    load.loadReplacementDue.mockResolvedValue(null);
    await one();
    expect(day()).toHaveValue("");
  });

  it("says when Studio was asked, and asks again only after a no or when it is done", async () => {
    const asks = () =>
      screen.queryByRole("form", { name: /^Ask Studio/, hidden: true });
    for (const [status, words, again, decline_reason] of [
      ["requested", "Asked Tue 22 Dec", false],
      ["accepted", "Asked Tue 22 Dec, accepted", false],
      ["declined", "Studio declined the request of Tue 22 Dec", true],
      ["done", "Studio finished the request of Tue 22 Dec", true],
      [
        "declined",
        "The request of Tue 22 Dec was closed: no longer needed",
        true,
        "No longer needed: the ad was stopped",
      ],
    ] as const) {
      load.loadAsked.mockResolvedValue(
        new Map([
          [
            "d1",
            {
              id: "h1",
              ad_creative_id: "d1",
              status,
              decline_reason,
              created_at: "2026-12-22T05:00:00Z",
            },
          ],
        ]),
      );
      await one();
      expect(screen.getByRole("link", { name: words })).toHaveAttribute(
        "href",
        "/handoffs/h1",
      );
      expect(asks() !== null, status).toBe(again);
      cleanup();
    }
    // The Head of Sales reads ads and files no handoff; an ad that is not tired needs none.
    load.loadAsked.mockResolvedValue(new Map());
    me("sales_head");
    await one();
    expect(asks()).toBeNull();
    cleanup();
    me("team_lead");
    const ad = (await load.loadAds()).rows[0];
    load.loadAds.mockResolvedValue({
      rows: [{ ...ad, fatigued: false }],
      cut: false,
    });
    await one();
    expect(asks()).toBeNull();
  });

  it("a link to a new handoff still chooses the department and the brand", async () => {
    render(await NewHandoffPage(query({ brand: BRAND, to: STUDIO })));
    const value = (label: string) =>
      (screen.getByLabelText(label) as HTMLSelectElement).value;
    expect(value("Receiving department")).toBe(STUDIO);
    expect(value("Brand (optional)")).toBe(BRAND);
    cleanup();
    render(await NewHandoffPage(query({ brand: "elsewhere", to: "<b>" })));
    expect(value("Receiving department")).toBe("");
    expect(value("Brand (optional)")).toBe("");
  });

  it("the last 14 days: today still running, a day without ads 0, a day nobody read a gap", async () => {
    await one();
    const value = (day: string) =>
      document.querySelector(`[data-bar="${day}"]`)?.getAttribute("data-value");
    expect(document.querySelectorAll("[data-bar]")).toHaveLength(14);
    expect(value("2026-12-26")).toBe("850000");
    expect(value("2026-12-25")).toBe("100000");
    expect(value("2026-12-24")).toBe("0");
    expect(document.querySelector("[data-limit]")).not.toBeNull();
    cleanup();
    const loaded = await load.loadAccount();
    load.loadAccount.mockResolvedValue({
      ...loaded,
      account: account({ history_read_at: null }),
      state: state({ last_day: "2026-12-24", spend_today: null }),
    });
    await one();
    expect(value("2026-12-26")).toBe("none");
    expect(value("2026-12-25")).toBe("none");
    expect(value("2026-12-24")).toBe("none");
    expect(value("2026-12-23")).toBe("50000");
  });

  it("says that results by hour and by place are not there yet, and draws nothing", async () => {
    await one();
    for (const name of ["When it converts", "Where it converts"])
      expect(
        screen.getByRole("heading", { name }).parentElement,
      ).toHaveTextContent(/The panel has no .* yet/);
  });

  it("the limits stand open for who sets them; a refused target shows itself", async () => {
    answer.now = {
      fields: { cpa_target: "Enter an amount" },
      values: { cpa_target: "x" },
    };
    await one();
    const form = within(
      screen.getByRole("form", { name: "Change the cap, budget and targets" }),
    );
    expect(form.getByLabelText("Daily cap (₹)")).toHaveValue("10000");
    const more = () =>
      form.getByText("Objective, owner and cost targets").closest("details");
    expect(more()).not.toHaveAttribute("open");
    await flush(async () => {
      fireEvent.click(form.getByRole("button", { name: /^Save cap/ }));
    });
    expect(more()).toHaveAttribute("open");
    // Two contacts, one of them on two channels.
    expect(text("[data-daily-report]")).toContain(
      "Daily report at 10:30 to 2 contacts.",
    );
  });

  it("shows names from the platform as text, and lets a long one break", async () => {
    await one();
    expect(document.querySelector("img")).toBeNull();
    const table = within(screen.getByRole("region", { name: /^Campaigns,/ }));
    expect(table.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(table.getByText(LONG).closest("th")).toHaveClass("wrap-anywhere");
    expect(table.getAllByText("Did not run")).toHaveLength(1);
    for (const each of document.querySelectorAll("table"))
      expect(each.parentElement).toHaveClass("relative", "overflow-x-auto");
  });

  it("fatigue, the day without delivery, the log and the check that is due", async () => {
    await one();
    expect(text("[data-fatigued=true]")).toBe(
      "Fatigued: seen 3.6 times, CTR down 41%",
    );
    const days = within(
      screen.getByRole("region", { name: /^Spend by day/, hidden: true }),
    );
    expect(days.getAllByRole("row", { hidden: true })).toHaveLength(31);
    expect(days.getByText("Thu 24 Dec").closest("tr")).toHaveTextContent(
      "Did not run",
    );
    expect(text("[data-change=c1]")).toContain(
      "Expected effectMore orders by Friday",
    );
    expect(text("[data-change=c1]")).toContain("ResultNot written yet");
    expect(text("[data-check=t1]")).toContain("EventsNot looked at");
    expect(text("[data-next-check]")).toContain(
      "A check is due since Tue 22 Dec",
    );
  });

  it("changes nothing at the platform: only links to it, and only our own forms", async () => {
    await one();
    const link = screen.getByRole("link", { name: /Open in Ads Manager/ });
    expect(link).toHaveAttribute(
      "href",
      "https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=123456789",
    );
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByRole("button", { name: /pause/i })).toBeNull();
  });

  it("a reader gets no form; an Employee no caps, and no priority mark", async () => {
    me("account_manager");
    const loaded = await load.loadAccount();
    load.loadAccount.mockResolvedValue({
      ...loaded,
      writes: false,
      limits: false,
    });
    await one();
    // But one: an Account Manager asks another department for work (docs/02 F9).
    expect(
      [...document.querySelectorAll("form")].map((f) =>
        f.getAttribute("aria-label"),
      ),
    ).toEqual(["Ask Studio to replace Soup reel"]);
    cleanup();
    me("employee");
    load.loadAccount.mockResolvedValue({ ...loaded, limits: false });
    await one();
    expect(
      document.querySelector(
        'form[aria-label="Change the cap, budget and targets"]',
      ),
    ).toBeNull();
    expect(
      document.querySelector('form[aria-label="Archive the account"]'),
    ).toBeNull();
    expect(document.querySelector('[name="sets_priority"]')).toBeNull();
    expect(
      document.querySelector('form[aria-label="Record a change"]'),
    ).not.toBeNull();
    for (const role of ["business_head", "founder"] as const) {
      cleanup();
      me(role);
      load.loadAccount.mockResolvedValue({ ...loaded, limits: true });
      await one();
      expect(
        document.querySelector('[name="sets_priority"]'),
        role,
      ).not.toBeNull();
      expect(
        document.querySelector('form[aria-label="Archive the account"]'),
        role,
      ).not.toBeNull();
    }
  });

  it("an archived account can only be brought back", async () => {
    const loaded = await load.loadAccount();
    load.loadAccount.mockResolvedValue({
      ...loaded,
      account: account({ archived_at: "2026-12-20T05:00:00Z" }),
    });
    await one();
    expect(
      [...document.querySelectorAll("form")].map((f) =>
        f.getAttribute("aria-label"),
      ),
    ).toEqual(["Bring the account back"]);
    expect(text("[data-last-read]")).toBe("Archived Sun 20 Dec.");
  });

  it("the plan of the brand beside the account's own budget (P3-T10)", async () => {
    const loaded = await load.loadAccount();
    load.loadAccount.mockResolvedValue({
      ...loaded,
      state: state({ plan_amount: 20000000 }),
    });
    await one();
    expect(text("[data-now=pace]")).toContain(
      "approved budget plan gives Meta ₹2,00,000, which is not this account's own budget.",
    );
    cleanup();
    load.loadAccount.mockResolvedValue({
      ...loaded,
      state: state({ plan_amount: 31000000, budget_from: "plan" }),
    });
    await one();
    expect(text("[data-now=pace]")).toContain("₹3,10,000 from the budget plan");
  });

  it("missing, hidden and a bad id look the same", async () => {
    load.loadAccount.mockResolvedValue(null);
    await one();
    const said = document.body.textContent;
    cleanup();
    await one({}, "no-id");
    expect(document.body.textContent).toBe(said);
    expect(said).toContain("This ad account is not available");
    cleanup();
    load.loadAccount.mockResolvedValue("error");
    await one();
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
  });
});

describe("the details form", () => {
  const form = (over: Partial<Account>, zone: boolean) => {
    const a = account(over);
    render(
      <DetailsForm
        account={{ ...a, version: versionOf({ ...a }, DETAILS) }}
        brands={[{ id: BRAND, label: "Demo Foods" }]}
        zone={zone}
      />,
    );
    return [...document.querySelectorAll("label")].map((l) => l.textContent);
  };
  it("number and time zone only until the first read, the zone not for an Employee", async () => {
    expect(form({}, true)).toEqual(["Brand"]);
    cleanup();
    expect(form({ last_synced_at: null }, true)).toEqual([
      "Brand",
      "Platform",
      "Account number",
      "Time zone",
    ]);
    cleanup();
    expect(form({ last_synced_at: null }, false)).toEqual([
      "Brand",
      "Platform",
      "Account number",
    ]);
    await flush(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save details" }));
    });
    expect(sent[0].time_zone).toBe("Asia/Kolkata");
  });
});

describe("the cap and targets form", () => {
  const filled = (a: Account) => ({
    ...a,
    version: versionOf({ ...a }, LIMITS),
  });
  const press = async () => {
    await flush(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Save cap and targets" }),
      );
    });
  };

  it("an old form never sends the new version: the sync's hourly stamp changes nothing, a colleague's change is said", async () => {
    const view = render(<LimitsForm account={filled(account())} owners={[]} />);
    const cap = () =>
      screen.getByLabelText("Daily cap (₹)") as HTMLInputElement;
    fireEvent.change(cap(), { target: { value: "12000" } });
    view.rerender(
      <LimitsForm
        account={filled(account({ last_synced_at: "2026-12-26T09:00:00Z" }))}
        owners={[]}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Load the new values" }),
    ).toBeNull();
    view.rerender(
      <LimitsForm
        account={filled(account({ daily_cap: 5000000 }))}
        owners={[]}
      />,
    );
    expect(cap().value).toBe("12000");
    await press();
    expect(sent[0]).toMatchObject({
      daily_cap: "12000",
      seen: '["sales",null,1000000,31000000,2,null,50000]',
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Load the new values" }),
    );
    expect(cap().value).toBe("50000");
    await press();
    expect(sent[1].seen).toContain("5000000");
  });

  it("keeps what was typed when it is refused, and has no rupee fields for another currency", async () => {
    answer.now = {
      fields: { daily_cap: "Enter an amount" },
      values: { daily_cap: "abc", objective: "leads" },
    };
    const view = render(<LimitsForm account={filled(account())} owners={[]} />);
    await press();
    expect(
      (screen.getByLabelText("Daily cap (₹)") as HTMLInputElement).value,
    ).toBe("abc");
    expect(
      (screen.getByLabelText("Main objective") as HTMLSelectElement).value,
    ).toBe("leads");
    expect(screen.getByText("Enter an amount")).toBeInTheDocument();
    view.unmount();
    render(
      <LimitsForm account={filled(account({ currency: "USD" }))} owners={[]} />,
    );
    expect(screen.queryByLabelText("Daily cap (₹)")).toBeNull();
    expect(screen.getByLabelText("ROAS floor")).toBeInTheDocument();
  });
});

describe("entering an account, and the brand's Ads tab", () => {
  it("offers the brand asked for; an Employee sees no caps; others see no form", async () => {
    render(await NewAdAccountPage(query({ brand: BRAND })));
    expect((screen.getByLabelText("Brand") as HTMLSelectElement).value).toBe(
      BRAND,
    );
    expect(screen.getByLabelText("Daily cap (₹)")).toBeInTheDocument();
    cleanup();
    me("founder");
    render(await NewAdAccountPage(query()));
    expect(screen.getByLabelText("Daily cap (₹)")).toBeInTheDocument();
    cleanup();
    me("employee");
    render(await NewAdAccountPage(query({ brand: "elsewhere" })));
    expect((screen.getByLabelText("Brand") as HTMLSelectElement).value).toBe(
      "",
    );
    expect(screen.queryByLabelText("Daily cap (₹)")).toBeNull();
    cleanup();
    me("account_manager");
    render(await NewAdAccountPage(query()));
    expect(document.querySelector("form")).toBeNull();
  });

  it("shows the brand's accounts with the approved plan beside their budgets", async () => {
    load.loadAccounts.mockResolvedValue([
      row({ state: state({ plan_amount: 40000000 }) }),
      row({
        account: account({ id: "a2", archived_at: "2026-12-01T00:00:00Z" }),
      }),
    ]);
    render(
      await AdsTab({
        brand: { id: BRAND, slug: "demo-foods", name: "Demo Foods" },
        period: "month",
      }),
    );
    expect(load.loadAccounts).toHaveBeenLastCalledWith("month", BRAND);
    expect(text("[data-budget-plan-lines]")).toContain(
      "Meta: ₹4,00,000, the budgets of its accounts add up to ₹3,10,000.",
    );
    expect(document.querySelectorAll("[data-ad-account]")).toHaveLength(1);
    expect(
      screen.getByRole("link", { name: "1 archived account" }),
    ).toHaveAttribute("href", `/agency/ads?brand=${BRAND}&show=archived`);
  });
});

describe("spent of the cap, short", () => {
  it("is in thousands and lakhs, and in full where short would look like the cap", () => {
    expect(ofText(5280000, 6000000)).toBe("₹52.8K / ₹60K");
    expect(ofText(5998000, 6000000)).toBe("₹59,980 / ₹60,000");
    expect(ofText(6000000, 6000000)).toBe("₹60K / ₹60K");
  });
});
