import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import DealPageView from "./[code]/page";
import SalesPage from "./page";

const requireMe = vi.fn();
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => (
    <p data-page-remarks={pageKey} />
  ),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const loadPipeline = vi.fn();
const loadPlannedCalls = vi.fn();
const loadDeal = vi.fn();
vi.mock("./_lib/data", () => ({
  PIPELINE_LIMIT: 500,
  loadPipeline: (...args: unknown[]) => loadPipeline(...args),
  loadPlannedCalls: (...args: unknown[]) => loadPlannedCalls(...args),
  loadDeal: (...args: unknown[]) => loadDeal(...args),
}));
// Null: the block could not be loaded. The counting is tested in _lib/overview-model.test.ts.
const overview = {
  loadLatestProposals: vi.fn(),
  loadLatestPlans: vi.fn(),
  loadCallOwners: vi.fn(),
  loadFunnel: vi.fn(),
  loadMinimums: vi.fn(),
  loadMonthInvoices: vi.fn(),
  loadOnboardings: vi.fn(),
  loadServiceNames: vi.fn(),
};
vi.mock("./_lib/overview", () =>
  Object.fromEntries(
    Object.keys({
      loadLatestProposals: 0,
      loadLatestPlans: 0,
      loadCallOwners: 0,
      loadFunnel: 0,
      loadMinimums: 0,
      loadMonthInvoices: 0,
      loadOnboardings: 0,
      loadServiceNames: 0,
    }).map((name) => [
      name,
      (...args: unknown[]) => overview[name as keyof typeof overview](...args),
    ]),
  ),
);
const markInvoiceSent = vi.fn();
vi.mock("../billing/actions", () => ({
  markInvoiceSent: (...args: unknown[]) => markInvoiceSent(...args),
}));
const loadRouting = vi.fn();
const loadLeadChecks = vi.fn();
const NONE = {
  lead_id: "l1",
  deals: [],
  visible: 0,
  capped: false,
  hidden: false,
};
vi.mock("./_lib/leads", () => ({
  ROUTING_LIMIT: 100,
  loadRouting: () => loadRouting(),
  loadLeadChecks: (...args: unknown[]) => loadLeadChecks(...args),
}));
vi.mock("./lead-actions", () => {
  const action = async () => ({ ok: true });
  return {
    assignLead: action,
    markDuplicate: action,
    unmarkDuplicate: action,
    disqualifyLead: action,
    recordFirstContact: action,
    closeMetaLeads: action,
  };
});
vi.mock("./[code]/_components/Onboarding.data", () => ({
  loadOnboarding: async () => ({ state: "before", brand: null, choices: null }),
}));
vi.mock("./[code]/_components/Onboarding.actions", () => ({}));
vi.mock("./actions", () => {
  const action = async () => ({ ok: true });
  return Object.fromEntries(
    [
      "claimCall",
      "moveDeal",
      "saveDeal",
      "planCall",
      "saveCall",
      "draftCall",
      "saveGrowthPlan",
      "saveProposal",
      "moveProposal",
      "logFollowUp",
      "createSow",
      "saveSow",
      "draftSow",
      "draftSowLine",
      "saveSowLine",
      "takeOffSowLine",
      "withdrawSow",
      "askSowApproval",
      "sendSow",
      "signSow",
      "approveSow",
      "saveContract",
      "saveContractLine",
      "signContract",
      "activateContract",
    ].map((name) => [name, action]),
  );
});
vi.mock("../tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
// Its own tests: brands/[slug]/_components/Scopes.test.tsx.
vi.mock("../brands/[slug]/_components/Scopes", () => ({
  DealScopes: ({ brandId }: { brandId: string }) => (
    <i data-testid="deal-scopes">{brandId}</i>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
  chatMeta: () => ({}),
}));
const openChat = vi.fn();
vi.mock("@/components/threads/PopoverProvider", () => ({
  useThreads: () => ({ openChat }),
  useThreadsOptional: () => null,
}));

const ROW = {
  id: "c0000000-0000-4000-8000-000000000001",
  code: "OPP-0001",
  company_name: "Trial Tea Company",
  stage: "c1",
  stage_entered_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  owner_id: "o1",
  account_manager_id: null,
  services_interested: ["social_media"],
  expected_monthly_value: null,
  next_action: null,
  next_action_due_on: null,
  lost_at_stage: null,
  lost_reason: null,
  nurture_until: null,
  follow_up_on: null,
  brand_id: null,
};
const PRICE = 12_500_000;

/** What the database hands this role: hidden columns are null (docs/04 §6). */
function dealFor(role: AppRole, extra: object = {}) {
  const prices = !["sales_exec", "sales_ops"].includes(role);
  const contacts = role !== "finance";
  return {
    state: "found",
    deal: {
      ...ROW,
      contact_name: "Riya Sample",
      contact_email: contacts ? "riya.sample@trial-tea.test" : null,
      contact_phone: null,
      source: "website",
      source_detail: null,
      city: null,
      qualification: null,
      expected_term_months: null,
      follow_up_on: null,
      first_contacted_at: null,
      won_at: null,
      competitor_context: null,
      duplicate_of: null,
      brand_id: null,
      updated_at: "u1",
    },
    brandName: null,
    checks: [{ stage: "c2", blocked: "Complete the C1 form first." }],
    moves: [],
    calls: [],
    callFields: {},
    plans: [],
    proposals: [
      {
        id: "p1",
        version: 1,
        status: "drafting",
        value: null,
        monthly_value: prices ? PRICE : null,
        term_months: 6,
        services: ["social_media"],
        below_billing_rule: prices ? true : null,
        file_url: null,
        brief_sent_at: null,
        sent_at: null,
        valid_until: null,
        decision_due_on: null,
        follow_up_due_on: null,
        created_by: null,
        updated_at: "u1",
      },
    ],
    followUps: [],
    sows: prices
      ? [
          {
            id: "s1",
            version: 1,
            status: "in_review",
            written_by: null,
            file_url: "https://example.com/sow",
            start_on: "2026-02-01",
            end_on: null,
            review_requested_at: null,
            approved_by: null,
            approved_at: null,
            sent_on: null,
            signed_on: null,
            signed_file_url: null,
            client_signatory: null,
            reporting_cadence: null,
            updated_at: "u1",
          },
        ]
      : [],
    sowLines: [],
    sowSeen: ["founder", "business_head"].includes(role)
      ? { version: 1, monthly_value: PRICE }
      : null,
    contracts: [],
    contractLines: [],
    invoices: [],
    names: { o1: "Farhan T." },
    services: [
      { id: "sv1", code: "social_media", name: "Social media management" },
    ],
    departments: [],
    people: [],
    ...extra,
  };
}

const search = (value: Record<string, string> = {}) => ({
  searchParams: Promise.resolve(value),
});
async function showDeal(role: AppRole, extra = {}, params = {}) {
  requireMe.mockResolvedValue(meFor(role));
  loadDeal.mockResolvedValue(dealFor(role, extra));
  return render(
    await DealPageView({
      params: Promise.resolve({ code: "OPP-0001" }),
      ...search(params),
    }),
  );
}

beforeEach(() => {
  for (const mock of [requireMe, loadPipeline, loadPlannedCalls, loadDeal])
    mock.mockReset();
  openChat.mockReset();
  loadRouting.mockReset().mockResolvedValue({
    leads: [],
    cut: false,
    owners: [],
    services: [],
    meta: { waiting: 0, lost: 0, newest_at: null },
  });
  loadLeadChecks
    .mockReset()
    .mockResolvedValue({ facts: null, duplicates: NONE, original: null });
  loadPlannedCalls.mockResolvedValue({ calls: [], names: {} });
  markInvoiceSent.mockReset();
  for (const mock of Object.values(overview)) mock.mockReset();
  overview.loadLatestProposals.mockResolvedValue(new Map());
  overview.loadLatestPlans.mockResolvedValue({ plans: new Map(), names: {} });
  overview.loadCallOwners.mockResolvedValue({ calls: [], names: {} });
  overview.loadFunnel.mockResolvedValue([]);
  overview.loadMinimums.mockResolvedValue({
    monthly: 3_500_000,
    deed: 10_000_000,
  });
  overview.loadMonthInvoices.mockResolvedValue({
    sent: 9,
    unsent: 0,
    rows: [],
    feesKnown: true,
  });
  overview.loadOnboardings.mockResolvedValue(new Map());
  overview.loadServiceNames.mockResolvedValue({
    social_media: "Social media management",
  });
  loadPipeline.mockResolvedValue({
    rows: [ROW],
    names: { o1: "Farhan T." },
    cut: false,
  });
});
afterEach(cleanup);

describe("/sales", () => {
  it.each(["team_lead", "employee", "hr", "portal_admin"] as const)(
    "loads nothing for %s",
    async (role) => {
      requireMe.mockResolvedValue(meFor(role));
      render(await SalesPage(search()));
      expect(loadPipeline).not.toHaveBeenCalled();
      expect(loadPlannedCalls).not.toHaveBeenCalled();
      expect(screen.queryByText("Trial Tea Company")).toBeNull();
    },
  );
  it("keeps hidden text inside the scrolling frames (375 px), and says when calls are left out", async () => {
    requireMe.mockResolvedValue(meFor("sales_head"));
    loadPlannedCalls.mockResolvedValue({
      calls: [
        {
          id: "k1",
          kind: "c1",
          scheduled_at: "2026-01-05T05:00:00Z",
          owner_id: null,
          deal: null,
        },
      ],
      names: {},
      cut: true,
    });
    const { unmount } = render(await SalesPage(search()));
    for (const table of screen.getAllByRole("table"))
      expect(table.parentElement).toHaveClass("relative", "overflow-x-auto");
    expect(screen.getAllByRole("table")).toHaveLength(2);
    expect(
      screen.getByText(/more calls than this list shows/),
    ).toBeInTheDocument();
    unmount();
    const { container } = render(await SalesPage(search({ layout: "board" })));
    expect(container.querySelector("[data-page-remarks=sales]")).not.toBeNull();
    expect(container.querySelector("[data-stage]")?.parentElement).toHaveClass(
      "relative",
      "overflow-x-auto",
    );
  });
  it("shows the deal in its stage with the days in it, and unknown money as unknown", async () => {
    requireMe.mockResolvedValue(meFor("sales_head"));
    const { unmount } = render(await SalesPage(search({ layout: "board" })));
    const column = screen.getByRole("region", { name: "C1, 1" });
    expect(
      within(column).getByRole("link", { name: "Trial Tea Company" }),
    ).toHaveAttribute("href", "/sales/OPP-0001");
    expect(within(column).getByText(/3 days in stage/)).toBeInTheDocument();
    unmount();
    render(await SalesPage(search()));
    const row = screen
      .getByRole("table", { name: "Open deals" })
      .querySelector("[data-deal]");
    expect(row).toHaveTextContent("No price yet");
    expect(row).toHaveTextContent(
      "Social media management · Lead owner Farhan T. · AM not named yet",
    );
    cleanup();
    // Who sees no price keeps the amount the lead was expected to bring.
    requireMe.mockResolvedValue(meFor("sales_ops"));
    render(await SalesPage(search()));
    expect(screen.getByText("Not known yet")).toBeInTheDocument();
  });
  it("?view=mine (Get started: your lead queue) shows only the person's deals, and stays while filtering", async () => {
    requireMe.mockResolvedValue(meFor("sales_exec"));
    loadPipeline.mockResolvedValue({ rows: [], names: {}, cut: false });
    const { unmount } = render(await SalesPage(search({ view: "mine" })));
    expect(loadPipeline).toHaveBeenCalledWith("open", true);
    expect(screen.getByText("No deals of yours here")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Lost" }).getAttribute("href"),
    ).toContain("view=mine");
    expect(
      screen
        .getByRole("link", { name: "Show everyone's deals" })
        .getAttribute("href"),
    ).not.toContain("view=mine");
    unmount();
    loadPipeline.mockClear();
    render(await SalesPage(search()));
    // One read serves the list and the blocks about every open deal.
    expect(loadPipeline.mock.calls).toEqual([["open", false]]);
    expect(
      screen
        .getByRole("link", { name: "Show only my deals" })
        .getAttribute("href"),
    ).toContain("view=mine");
  });
  it("lists lost deals with their reason and stage", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    loadPipeline.mockResolvedValue({
      rows: [
        {
          ...ROW,
          stage: "lost",
          lost_at_stage: "proposal",
          lost_reason: "Chose a rival",
        },
      ],
      names: {},
      cut: false,
    });
    render(await SalesPage(search({ show: "lost" })));
    expect(loadPipeline).toHaveBeenCalledWith("lost", false);
    expect(screen.getByText("Chose a rival")).toBeInTheDocument();
    expect(screen.getByText("Proposal")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New lead" })).toBeInTheDocument();
  });
  it("offers an unclaimed call only to those who take calls", async () => {
    loadPlannedCalls.mockResolvedValue({
      calls: [
        {
          id: "k1",
          kind: "c1",
          scheduled_at: "2020-01-05T05:00:00Z",
          owner_id: null,
          deal: { id: ROW.id, code: ROW.code, company_name: ROW.company_name },
        },
      ],
      names: {},
    });
    requireMe.mockResolvedValue(meFor("sales_exec"));
    const { unmount } = render(await SalesPage(search()));
    expect(
      screen.getByRole("button", {
        name: /^I'll take this C1: Trial Tea Company/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/not recorded yet/)).toBeInTheDocument();
    unmount();
    requireMe.mockResolvedValue(meFor("finance"));
    render(await SalesPage(search()));
    expect(
      screen.queryByRole("button", {
        name: /^I'll take this C1: Trial Tea Company/,
      }),
    ).toBeNull();
    expect(screen.getByText("Unclaimed")).toBeInTheDocument();
  });
  it("says so when the list could not be loaded", async () => {
    requireMe.mockResolvedValue(meFor("sales_head"));
    loadPipeline.mockResolvedValue(null);
    render(await SalesPage(search()));
    expect(
      screen.getByText(/The deals could not be loaded/),
    ).toBeInTheDocument();
  });
});

describe("/sales/[code]", () => {
  it.each(["sales_exec", "sales_ops"] as const)(
    "has no price, SOW or minimum for %s",
    async (role) => {
      const { container } = await showDeal(role);
      expect(container.innerHTML).not.toMatch(/1,25,000|12500000/);
      expect(screen.queryByText("Deal amount")).toBeNull();
      expect(screen.queryByText(/below the billing minimum/)).toBeNull();
      expect(
        screen.getAllByText("Hidden for your role").length,
      ).toBeGreaterThan(2);
      expect(screen.queryByRole("button", { name: "Approve SOW" })).toBeNull();
    },
  );
  it("asks the Account Manager, the Business Head and the Founder when the brief was sent, nobody else", async () => {
    await showDeal("account_manager");
    const proposals = screen.getByRole("region", { name: "Proposals" });
    expect(proposals).toHaveTextContent("Brief sent (IST)Not recorded yet");
    fireEvent.click(
      within(proposals).getByRole("button", { name: "Edit this version" }),
    );
    expect(
      within(proposals).getByLabelText("Brief sent to the Team Leads (IST)"),
    ).toHaveAttribute("type", "datetime-local");
    for (const role of ["business_head", "founder"] as const) {
      cleanup();
      await showDeal(role);
      fireEvent.click(
        screen.getByRole("button", { name: "Edit this version" }),
      );
      expect(
        screen.getByLabelText("Brief sent to the Team Leads (IST)"),
      ).toBeInTheDocument();
    }
    cleanup();
    await showDeal("sales_head");
    fireEvent.click(screen.getByRole("button", { name: "Edit this version" }));
    expect(
      screen.queryByLabelText("Brief sent to the Team Leads (IST)"),
    ).toBeNull();
  });
  it("tells a hidden contact from a missing one", async () => {
    await showDeal("finance");
    const email = screen.getByText("Email").parentElement;
    expect(email).toHaveTextContent("Hidden for your role");
    cleanup();
    await showDeal("sales_head");
    expect(screen.getByText("Email").parentElement).toHaveTextContent(
      "riya.sample@trial-tea.test",
    );
    expect(screen.getByText("Phone").parentElement).toHaveTextContent(
      "Not recorded yet",
    );
  });
  it.each(["founder", "business_head"] as const)(
    "shows %s the amount and the note, with nothing to approve but the SOW (Q-15)",
    async (role) => {
      await showDeal(role);
      const amount = screen.getByRole("region", { name: "Deal amount" });
      expect(amount).toHaveTextContent("1,25,000");
      expect(amount).toHaveTextContent("below the billing minimum");
      expect(
        screen
          .getAllByRole("button", { name: /approv/i })
          .map((button) => button.textContent),
      ).toEqual(["Approve SOW"]);
    },
  );
  it("does not offer the approval to the Account Manager", async () => {
    await showDeal("account_manager");
    expect(screen.queryByRole("button", { name: "Approve SOW" })).toBeNull();
    expect(screen.getByText("Waiting for approval")).toBeInTheDocument();
  });
  it("tells the approver when the values could not be loaded", async () => {
    await showDeal("founder", { sowSeen: null });
    expect(
      screen.getByText(/values to approve could not be loaded/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve SOW" })).toBeNull();
  });
  describe("a SOW line", () => {
    const line = {
      id: "l1",
      sow_id: "s1",
      service_id: "sv1",
      deliverable: "Reels",
      quantity_per_month: 12,
      unit: null,
      owner_department_id: null,
      timeline: null,
      exclusions: null,
      acceptance_criteria: null,
      goal_metric: null,
      updated_at: "u1",
    };
    const sowAt = (status: string) => ({
      sows: [{ ...dealFor("account_manager").sows[0], status }],
      sowLines: [line],
    });
    it.each(["draft", "in_review", "approved", "sent"])(
      "can be taken off by its writer while the SOW is %s, and says what that does",
      async (status) => {
        await showDeal("account_manager", sowAt(status));
        expect(
          screen.getByRole("button", { name: "Take off Reels" }),
        ).toHaveTextContent("Take off");
        expect(
          screen.getByText(/taking a line off clears the approval/),
        ).toBeInTheDocument();
      },
    );
    it("stays once the SOW is signed, and for those who do not write it", async () => {
      await showDeal("account_manager", sowAt("signed"));
      expect(screen.getByText(/: Reels$/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Take off/ })).toBeNull();
      cleanup();
      await showDeal("sales_head", sowAt("draft"));
      expect(screen.queryByRole("button", { name: /^Take off/ })).toBeNull();
      cleanup();
      await showDeal("business_head", sowAt("draft"));
      expect(
        screen.getByRole("button", { name: /^Take off/ }),
      ).toBeInTheDocument();
    });
  });
  describe("SOW versions", () => {
    const at = (version: number, status: string, extra = {}) => ({
      ...dealFor("account_manager").sows[0],
      id: `s${version}`,
      version,
      status,
      ...extra,
    });
    const signed = at(1, "signed", { signed_on: "2026-02-01" });
    it("asks before a new version of a signed SOW", async () => {
      await showDeal("account_manager", { sows: [signed] });
      fireEvent.click(screen.getByRole("button", { name: "New SOW version" }));
      expect(
        screen.getByText(/the deal cannot go to onboarding or active until/),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Withdraw this version" }),
      ).toBeNull();
    });
    it("offers to withdraw a version that is not signed, to its writers only", async () => {
      await showDeal("account_manager", { sows: [at(2, "draft"), signed] });
      fireEvent.click(
        screen.getByRole("button", { name: "Withdraw this version" }),
      );
      expect(
        screen.getByText(/The signed version counts again\./),
      ).toBeInTheDocument();
      cleanup();
      await showDeal("sales_head", { sows: [at(2, "draft"), signed] });
      expect(
        screen.queryByRole("button", { name: "Withdraw this version" }),
      ).toBeNull();
      cleanup();
      await showDeal("founder", { sows: [at(2, "draft"), signed] });
      expect(
        screen.getByRole("button", { name: "Withdraw this version" }),
      ).toBeInTheDocument();
    });
    it("goes back to the signed version after that, and names the withdrawn one", async () => {
      await showDeal("account_manager", {
        sows: [at(2, "superseded"), signed],
      });
      expect(screen.getByText("Withdrawn")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "New SOW version" }));
      expect(screen.getByText(/^Version 1 is signed\./)).toBeInTheDocument();
    });
    it("says from the database whether the deal can go to onboarding", async () => {
      const deal = { ...dealFor("account_manager").deal, stage: "sow" };
      const onboarding = () =>
        screen.getByRole("region", { name: "Onboarding" });
      const blocked = "SOW version 2 is not approved yet.";
      await showDeal("account_manager", {
        deal,
        sows: [at(2, "draft"), signed],
        checks: [{ stage: "onboarding", blocked }],
      });
      expect(onboarding()).toHaveTextContent(blocked);
      expect(onboarding()).not.toHaveTextContent("can go to onboarding");
      cleanup();
      await showDeal("account_manager", {
        deal,
        sows: [signed],
        checks: [{ stage: "onboarding", blocked: null }],
      });
      expect(onboarding()).toHaveTextContent("can go to onboarding");
    });
  });
  it("asks for performance terms only when the contract earns on performance", async () => {
    await showDeal("sales_head", {
      deal: { ...dealFor("sales_head").deal, brand_id: "b1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add a contract" }));
    const form = within(screen.getByRole("form", { name: "New contract" }));
    expect(form.queryByLabelText("Percentage of")).toBeNull();
    fireEvent.change(form.getByLabelText("Pricing model"), {
      target: { value: "performance" },
    });
    for (const label of [
      "Performance fee (percent)",
      "Percentage of",
      "Cap on the performance fee (rupees)",
    ])
      expect(form.getByLabelText(label)).toBeInTheDocument();
  });
  it("shows a planned call's meeting, and no title to who may not see it", async () => {
    const call = {
      id: "k1",
      kind: "c1",
      status: "scheduled",
      scheduled_at: "2099-01-05T05:00:00Z",
      held_at: null,
      owner_id: "o1",
      notes: null,
      notes_complete: false,
      decisions: null,
      next_action: null,
      next_follow_up_at: null,
      updated_at: "u1",
      meeting_id: "m1",
      meeting: {
        id: "m1",
        title: "C1 call: Trial Tea Company",
        status: "scheduled",
        meet_url: "https://meet.google.com/abc-defg-hij",
        gcal_synced_at: "u",
        gcal_error: null,
      },
    };
    await showDeal("sales_head", {
      calls: [call],
      calendar: { connected: true, lastOkAt: null },
    });
    expect(
      screen.getByRole("link", { name: /^Open in the calendar/ }),
    ).toHaveAttribute("href", "/calendar/m1");
    expect(
      screen.getByRole("link", { name: /^Join .* on Google Meet$/ }),
    ).toHaveAttribute("href", call.meeting.meet_url);
    cleanup();
    await showDeal("sales_head", { calls: [{ ...call, meeting: null }] });
    expect(
      screen.getByText("In the calendar of the people on this call"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Not in the calendar\./)).toBeNull();
    cleanup();
    // Its meeting was taken away by somebody who may not change the call.
    await showDeal("sales_head", {
      calls: [{ ...call, meeting_id: null, meeting: null }],
    });
    expect(
      screen.getByText(
        /^Not in the calendar\. Open the form and save the call/,
      ),
    ).toBeInTheDocument();
  });
  it("does not ask for amounts in a note that others read", async () => {
    await showDeal("account_manager");
    const payment = screen.getByRole("region", {
      name: "Pro forma and payment",
    });
    expect(payment).toHaveTextContent("Leave out the amounts");
    expect(payment).not.toHaveTextContent("payment details");
  });
  it("tells who writes contracts what another fee or term does, and shows the committed months", async () => {
    const deal = { ...dealFor("sales_head").deal, brand_id: "b1" };
    const contract = {
      id: "k1",
      number: "C-1",
      pricing_model: "retainer",
      status: "draft",
      start_on: "2027-02-01",
      end_on: null,
      term_months: 12,
      monthly_fee: PRICE,
      one_time_fee: null,
      performance_terms: { rate: 10 },
      renewal_on: null,
      signed_on: null,
      signed_deed_url: null,
      below_billing_rule: false,
      updated_at: "u1",
    };
    const once = {
      id: "cl1",
      contract_id: "k1",
      service_id: "sv1",
      service_name: "Photography",
      monthly_fee: null,
      one_time_fee: 7_000_000,
      start_on: null,
      end_on: null,
      updated_at: "u1",
    };
    await showDeal("sales_head", {
      deal,
      contracts: [contract],
      contractLines: [once],
    });
    // The client is known, so an older scope of it is looked for (P5).
    expect(screen.getByTestId("deal-scopes")).toHaveTextContent("b1");
    const section = screen.getByRole("region", { name: "Contract" });
    expect(section).toHaveTextContent("Photography · ₹70,000 once");
    expect(
      within(section).getByText("Performance terms").parentElement,
    ).toHaveTextContent("rate: 10");
    expect(section).toHaveTextContent("clears the approval of the SOW");
    expect(section).toHaveTextContent(
      "cannot move to onboarding or active until the contract matches again",
    );
    expect(section).toHaveTextContent(
      "The Business Head and the Founder are told.",
    );
    expect(section).toHaveTextContent("Enter the fee on the contract first");
    expect(
      within(section).getByText("Committed months").parentElement,
    ).toHaveTextContent("12");
    cleanup();
    await showDeal("account_manager", { deal, contracts: [contract] });
    expect(
      screen.queryByText(/Enter the fee on the contract first/),
    ).toBeNull();
  });
  it("opens the remarks from the notification's link, and only then", async () => {
    await showDeal("founder", {}, { tab: "remarks" });
    expect(openChat).toHaveBeenCalledTimes(1);
    expect(openChat.mock.calls[0][0].key).toMatchObject({
      recordType: "opportunity",
      recordId: ROW.id,
    });
    cleanup();
    openChat.mockReset();
    await showDeal("founder");
    expect(openChat).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Read or write remarks" }),
    ).toBeInTheDocument();
  });
  it("gives a reader no way to move or edit the deal", async () => {
    await showDeal("finance");
    expect(screen.queryByRole("button", { name: "Move deal" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Edit the details" }),
    ).toBeNull();
  });
  it("looks the same for a missing deal and one that is not theirs", async () => {
    requireMe.mockResolvedValue(meFor("sales_exec"));
    loadDeal.mockResolvedValue({ state: "missing" });
    render(
      await DealPageView({
        params: Promise.resolve({ code: "OPP-0009" }),
        ...search(),
      }),
    );
    expect(screen.getByText("Deal not found")).toBeInTheDocument();
  });
  it("does not even ask for a role without the pipeline", async () => {
    requireMe.mockResolvedValue(meFor("team_lead"));
    render(
      await DealPageView({
        params: Promise.resolve({ code: "OPP-0001" }),
        ...search(),
      }),
    );
    expect(loadDeal).not.toHaveBeenCalled();
  });
});

describe("/sales as in the prototype", () => {
  const LATE = "2020-01-05";
  const open = (extra = {}) => ({ ...ROW, stage: "proposal", ...extra });
  const sent = (extra = {}) => ({
    id: "p1",
    opportunity_id: ROW.id,
    version: 1,
    status: "sent",
    value: null,
    monthly_value: 2_500_000,
    term_months: 3,
    below_billing_rule: true,
    sent_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    follow_up_due_on: LATE,
    ...extra,
  });
  const show = async (role: AppRole, params = {}) => {
    requireMe.mockResolvedValue(meFor(role));
    return render(await SalesPage(search(params)));
  };
  const region = (name: string | RegExp) =>
    screen.getByRole("region", { name });

  it("lists a sent proposal with its late follow-up, and logs one there", async () => {
    loadPipeline.mockResolvedValue({
      rows: [open()],
      names: { o1: "Farhan T." },
      cut: false,
    });
    overview.loadLatestProposals.mockResolvedValue(new Map([[ROW.id, sent()]]));
    await show("sales_head");
    const card = region("Proposals waiting for a reply");
    expect(card).toHaveTextContent("Sent 2 days ago");
    expect(within(card).getByText(/follow-up was due/)).toHaveClass(
      "text-status-critical",
    );
    fireEvent.click(
      within(card).getByRole("button", {
        name: "Log follow-up: Trial Tea Company",
      }),
    );
    expect(
      within(card).getByLabelText("What the client said (required)"),
    ).toBeInTheDocument();
    cleanup();
    await show("finance");
    expect(screen.queryByRole("button", { name: /^Log follow-up/ })).toBeNull();
  });

  it("shows amounts under the minimum to who sees prices, and nothing of them to the others", async () => {
    loadPipeline.mockResolvedValue({ rows: [open()], names: {}, cut: false });
    overview.loadLatestProposals.mockResolvedValue(new Map([[ROW.id, sent()]]));
    await show("sales_head");
    const rules = region("Billing rules check");
    expect(rules).toHaveTextContent("Deed ₹75,000 · ₹25,000 a month");
    expect(rules).toHaveTextContent("₹1L for a deed");
    expect(rules).toHaveTextContent("It is not blocked.");
    expect(screen.getByRole("table", { name: "Open deals" })).toHaveTextContent(
      "₹75,000",
    );
    for (const role of ["sales_exec", "sales_ops"] as const) {
      cleanup();
      overview.loadMinimums.mockClear();
      overview.loadMonthInvoices.mockClear();
      const { container } = await show(role);
      expect(
        screen.queryByRole("region", { name: /Billing rules/ }),
      ).toBeNull();
      expect(screen.queryByRole("region", { name: /^Invoices/ })).toBeNull();
      expect(overview.loadMinimums).not.toHaveBeenCalled();
      expect(overview.loadMonthInvoices).not.toHaveBeenCalled();
      expect(screen.queryByRole("columnheader", { name: "Deed" })).toBeNull();
      expect(container.innerHTML).not.toMatch(/75,000|25,000/);
    }
  });

  it("marks an invoice sent for who may, and only shows it to the Head of Sales", async () => {
    overview.loadMonthInvoices.mockResolvedValue({
      sent: 10,
      unsent: 2,
      feesKnown: true,
      rows: [
        {
          contract_id: "k1",
          invoice_id: "i1",
          due_by: null,
          brand: "Oakline Trial",
          account_manager: "Dev S.",
          monthly_fee: null,
        },
        {
          contract_id: "k2",
          invoice_id: null,
          due_by: null,
          brand: "Crest Trial",
          account_manager: null,
          monthly_fee: 8_500_000,
        },
      ],
    });
    markInvoiceSent.mockResolvedValue({ saved: true });
    await show("account_manager");
    const card = region(/^Invoices for/);
    expect(card).toHaveTextContent("10 sent. 2 not sent yet:");
    expect(card).toHaveTextContent("no monthly fee on the contract");
    expect(card).toHaveTextContent("Not added by Finance yet");
    fireEvent.click(
      within(card).getByRole("button", {
        name: "Mark sent: invoice of Oakline Trial",
      }),
    );
    expect(
      await within(card).findByText(
        "The invoice of Oakline Trial is marked as sent today.",
      ),
    ).toBeInTheDocument();
    expect(markInvoiceSent.mock.calls[0][1].get("id")).toBe("i1");
    cleanup();
    await show("sales_head");
    expect(screen.queryByRole("button", { name: /^Mark sent/ })).toBeNull();
    expect(
      screen.getByRole("link", { name: "Open the invoice of Oakline Trial" }),
    ).toHaveAttribute("href", "/billing/i1");
    cleanup();
    await show("business_head");
    expect(
      screen.getByRole("link", { name: "Add the invoice of Crest Trial" }),
    ).toBeInTheDocument();
  });

  it("names a deal without a growth plan, and counts what reached the stage", async () => {
    loadPipeline.mockResolvedValue({
      rows: [
        open(),
        { ...ROW, id: "c2", code: "OPP-0002", company_name: "Early Trial" },
      ],
      names: {},
      cut: false,
    });
    await show("sales_exec");
    const plans = region("Growth plans");
    expect(within(plans).getByText("Not recorded")).toBeInTheDocument();
    expect(plans).toHaveTextContent("1 of 2 open deals reached");
    expect(plans).not.toHaveTextContent("Early Trial");
    expect(
      within(plans).getByRole("link", {
        name: "Record the growth plan of Trial Tea Company",
      }),
    ).toHaveAttribute("href", "/sales/OPP-0001#growth-plan");
  });

  it("draws the steps, names the weakest, and says what is not counted", async () => {
    const step = (
      at: number,
      stage: string,
      reached: number,
      lost: number,
    ) => ({
      step: at,
      stage,
      optional: false,
      reached,
      lost_here: 0,
      lost_pct: lost,
      deals: 12,
      left_out: 3,
    });
    overview.loadFunnel.mockResolvedValue([
      step(1, "lead", 12, 10),
      step(2, "contacted", 9, 25),
      step(3, "c1", 6, 0),
    ]);
    await show("sales_ops");
    const funnel = region("Where clients drop");
    expect(funnel).toHaveTextContent(
      "Weakest step: Contacted to C1. 25% of the deals decided there were lost.",
    );
    expect(funnel).toHaveTextContent("12 deals counted, active clients too.");
    expect(funnel).toHaveTextContent("3 left out");
    cleanup();
    overview.loadFunnel.mockResolvedValue(null);
    await show("sales_ops");
    expect(
      screen.getByText(/The steps could not be counted/),
    ).toBeInTheDocument();
  });

  it("says who has the C1 and C2, and that a planned one is unclaimed", async () => {
    const call = (kind: string, owner_id: string | null) => ({
      opportunity_id: ROW.id,
      kind,
      status: "scheduled",
      scheduled_at: LATE,
      owner_id,
    });
    overview.loadCallOwners.mockResolvedValue({
      calls: [call("c1", null), call("c1", "o1"), call("c2", null)],
      names: { o1: "Farhan T." },
    });
    await show("sales_head");
    const row = screen
      .getByRole("table", { name: "Open deals" })
      .querySelector("[data-deal]") as HTMLElement;
    expect(row).toHaveTextContent("C1 Farhan T.");
    expect(within(row).getByText("C2 unclaimed")).toHaveClass(
      "text-status-critical",
    );
  });

  it("opens a deal in its row with the move; what a refusal leads to is on the deal's page", async () => {
    loadDeal.mockResolvedValue({
      ...dealFor("sales_head"),
      checks: [
        { stage: "c2", blocked: "Record the C1 call as completed first." },
      ],
    });
    const { container } = await show("sales_head", { open: "OPP-0001" });
    expect(loadDeal).toHaveBeenCalledWith("OPP-0001");
    const opened = container.querySelector("[data-deal-opened]") as HTMLElement;
    expect(opened).toHaveTextContent("To leave “C1”:");
    expect(
      within(opened).getByRole("button", { name: "Move deal" }),
    ).toBeInTheDocument();
    expect(
      within(opened).getByRole("link", { name: "Go to calls" }),
    ).toHaveAttribute("href", "/sales/OPP-0001#calls");
    expect(
      within(opened).getByRole("link", { name: "Open the deal" }),
    ).toHaveAttribute("href", "/sales/OPP-0001");
    const name = screen.getByRole("link", {
      name: "Trial Tea Company",
      expanded: true,
    });
    expect(name.getAttribute("href")).not.toContain("open=");
    cleanup();
    await show("finance", { open: "OPP-0001" });
    expect(screen.queryByRole("button", { name: "Move deal" })).toBeNull();
    cleanup();
    loadDeal.mockClear();
    await show("sales_head");
    expect(loadDeal).not.toHaveBeenCalled();
    expect(
      screen
        .getByRole("link", { name: "Trial Tea Company", expanded: false })
        .getAttribute("href"),
    ).toContain("open=OPP-0001");
  });

  it("an opened deal that left the list is still answered, and one that is not theirs is not named", async () => {
    loadDeal.mockResolvedValue({
      ...dealFor("sales_head"),
      deal: { ...dealFor("sales_head").deal, code: "OPP-0009", stage: "lost" },
    });
    await show("sales_head", { open: "OPP-0009" });
    expect(
      screen.getByText(/is not in this list\. Its stage is Lost\./),
    ).toBeInTheDocument();
    cleanup();
    loadDeal.mockResolvedValue({ state: "missing" });
    await show("sales_exec", { open: "OPP-0009" });
    expect(
      screen.getByText("There is no deal OPP-0009 that you can see."),
    ).toBeInTheDocument();
  });

  it("each running onboarding leads to its checklist, with how far it is", async () => {
    loadPipeline.mockResolvedValue({
      rows: [open({ stage: "onboarding" })],
      names: {},
      cut: false,
    });
    overview.loadOnboardings.mockResolvedValue(
      new Map([[ROW.id, { state: "started", done: 7, total: 10 }]]),
    );
    await show("account_manager");
    const block = region("Onboarding");
    expect(block).toHaveTextContent("7 of 10 done");
    expect(within(block).getByRole("link")).toHaveAttribute(
      "href",
      "/sales/OPP-0001#onboarding",
    );
  });
});

describe("/sales/[code] in two columns", () => {
  it("marks the step the deal stands on", async () => {
    await showDeal("sales_head");
    const steps = screen.getByRole("list", { name: "Steps of this deal" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(13);
    expect(steps.querySelector('[aria-current="step"]')).toHaveTextContent(
      "C1",
    );
  });
  it("keeps the first steps of a lead with the work, and later beside it", async () => {
    const { deal } = dealFor("sales_ops");
    const before = (a: string, b: string) =>
      screen
        .getByRole("region", { name: a })
        .compareDocumentPosition(screen.getByRole("region", { name: b })) &
      Node.DOCUMENT_POSITION_FOLLOWING;
    await showDeal("sales_ops", { deal: { ...deal, stage: "lead" } });
    expect(before("Lead", "Calls")).toBeTruthy();
    cleanup();
    loadLeadChecks.mockResolvedValue({
      facts: null,
      duplicates: { ...NONE, hidden: true },
      original: null,
    });
    await showDeal("sales_ops");
    expect(before("Onboarding", "Lead")).toBeTruthy();
  });
});

describe("lead intake (P2-T09)", () => {
  it.each([
    ["sales_ops", true],
    ["sales_head", true],
    ["business_head", true],
    ["founder", true],
    ["sales_exec", false],
    ["account_manager", false],
    ["finance", false],
  ] as const)("%s sees the leads to assign: %s", async (role, sees) => {
    requireMe.mockResolvedValue(meFor(role));
    render(await SalesPage(search()));
    expect(
      screen.queryByRole("heading", { name: "Leads to assign" }) !== null,
    ).toBe(sees);
    expect(loadRouting).toHaveBeenCalledTimes(sees ? 1 : 0);
  });

  const lead = (role: AppRole, change = {}) => {
    const { deal } = dealFor(role);
    return { deal: { ...deal, stage: "lead", ...change } };
  };
  const facts = {
    lead_id: ROW.id,
    enquiry: "Please call https://evil.test",
    assign_due_at: "2027-01-04T07:00:00Z",
    assign_minutes_left: null,
    contact_due_at: "2027-01-04T09:00:00Z",
    contact_minutes_left: null,
  };

  it("a later deal has no empty Lead section for Finance, but says when a lookup failed", async () => {
    loadLeadChecks.mockResolvedValue({
      facts: null,
      duplicates: null,
      original: null,
    });
    await showDeal("finance");
    expect(screen.queryByRole("region", { name: "Lead" })).toBeNull();
    cleanup();
    await showDeal("sales_ops");
    expect(screen.getByText(/duplicates could not be looked up/)).toBeTruthy();
  });
  it("the owner records the first contact and disqualifies, but marks no duplicate", async () => {
    await showDeal("sales_exec", lead("sales_exec"));
    const section = screen.getByRole("region", { name: "Lead" });
    expect(
      within(section).getByRole("button", { name: "Record first contact now" }),
    ).toBeTruthy();
    expect(
      within(section).getByRole("button", { name: "Disqualify" }),
    ).toBeTruthy();
    expect(
      within(section).queryByRole("button", { name: "Mark as duplicate" }),
    ).toBeNull();
  });
  it("says whether the first contact was in time, and links nothing the prospect wrote", async () => {
    loadLeadChecks.mockResolvedValue({
      facts,
      duplicates: NONE,
      original: null,
    });
    await showDeal(
      "sales_ops",
      lead("sales_ops", { first_contacted_at: "2027-01-04T09:30:00Z" }),
    );
    const section = screen.getByRole("region", { name: "Lead" });
    expect(section.textContent).toContain("· late");
    expect(section.querySelector("a")).toBeNull();
  });
  it("a marked duplicate names the other deal only to those who may see it", async () => {
    const marked = { duplicate_of: "c2" };
    await showDeal("sales_exec", lead("sales_exec", marked));
    expect(
      screen.getByText(/Marked as a duplicate of\s*another deal/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Not a duplicate" }),
    ).toBeNull();
    cleanup();
    loadLeadChecks.mockResolvedValue({
      facts: null,
      duplicates: NONE,
      original: { code: "OPP-0002", company_name: "Demo" },
    });
    await showDeal("sales_ops", lead("sales_ops", marked));
    expect(screen.getByRole("link", { name: "OPP-0002" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Not a duplicate" }),
    ).toBeTruthy();
  });
});
