import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReportDetail, ReportRow } from "./_lib/data";

// The pages and the summary box of the client reports (P3-T09). The reads and the actions are
// replaced; what the database refuses is in supabase/tests/triggers/client_reports.test.sql.
const me = vi.hoisted(() => ({ role: "account_manager" }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => me }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label, goTo }: { label: string; goTo: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} data-to={goTo} />
  ),
}));
const load = vi.hoisted(() => ({
  reports: vi.fn(),
  report: vi.fn(),
  setup: vi.fn(),
  brands: vi.fn(async () => [
    { id: "b0000000-0000-4000-8000-000000000001", slug: "demo", name: "Demo" },
  ]),
}));
vi.mock("./_lib/data", () => ({
  REPORT_LIMIT: 200,
  loadReports: load.reports,
  loadReport: load.report,
  loadReportBrands: load.brands,
  loadDailySetup: load.setup,
}));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
const save = vi.hoisted(() => vi.fn());
const press = vi.hoisted(() => vi.fn(async () => ({ done: "Done." })));
vi.mock("./actions", () => ({
  saveSummary: save,
  approveReport: press,
  refreshReport: press,
  sendReport: press,
  reopenReport: press,
}));

import { BrandReports } from "./_components/BrandReports";
import { SAVE_AFTER_MS, SummaryEditor } from "./_components/SummaryEditor";
import ReportPage from "./[id]/page";
import ReportsPage from "./page";

const ID = "58000000-0000-4000-8000-000000000001";
const LONG = "w".repeat(90);
const row = (over: Partial<ReportRow> = {}): ReportRow => ({
  id: ID,
  kind: "monthly",
  period_start: "2026-11-01",
  due_at: "2026-12-05T13:00:00Z",
  sent_at: null,
  status: "draft",
  status_note: null,
  channel: null,
  revision: 1,
  brand: { id: "b1", slug: "demo", name: "Demo" },
  ...over,
});
const detail = (over: Partial<ReportDetail> = {}): ReportDetail => ({
  ...row(),
  data: {
    brand: "Demo",
    period: "November 2026",
    sections: [
      {
        key: "meta",
        title: "Meta Ads",
        rows: [
          {
            label: "Spend",
            text: "₹56,000",
            change: "12% more than in October",
          },
          { label: LONG, text: "Not available" },
        ],
      },
      {
        key: "google",
        title: "Google Ads",
        note: "Not available yet.",
        rows: [],
      },
    ],
    notes: ["Meta counts a lead within 7 days of a click."],
    manager: { name: "Asha Rao", email: "asha@kigantoglobal.test" },
  },
  data_at: "2026-12-02T00:41:00.123456+00:00",
  summary: null,
  approved_at: null,
  approved_by: null,
  deliveries: [],
  recipients: [{ contact_id: "c1", name: "Dev Fixture", channel: "email" }],
  mayWrite: true,
  maySend: true,
  ...over,
});
const page = async (over: Partial<ReportDetail> = {}) => {
  load.report.mockResolvedValue(detail(over));
  render(await ReportPage({ params: Promise.resolve({ id: ID }) }));
};
const button = (name: string) => screen.queryByRole("button", { name });

beforeEach(() => {
  me.role = "account_manager";
  save.mockReset().mockResolvedValue({ saved: true });
  press.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("/reports", () => {
  const list = async (
    query: Record<string, string> = {},
    rows: ReportRow[] | null = [row()],
  ) => {
    load.reports.mockResolvedValue(rows && { rows, cut: false });
    render(await ReportsPage({ searchParams: Promise.resolve(query) }));
  };

  it("lists each report with its brand, state, due day and remark badge", async () => {
    await list({}, [
      row(),
      row({
        id: ID.replace(/1$/, "2"),
        kind: "daily",
        period_start: "2026-12-24",
        status: "not_sent",
        status_note: "meta_late",
      }),
      row({
        id: ID.replace(/1$/, "3"),
        status: "sent",
        sent_at: "2026-12-04T05:00:00Z",
        channel: "email, whatsapp",
      }),
    ]);
    expect(
      screen
        .getAllByRole("link", { name: "Monthly report, November 2026" })[0]
        .getAttribute("href"),
    ).toBe(`/reports/${ID}`);
    const [, monthly, daily, sent] = screen.getAllByRole("row");
    expect(within(monthly).getByText("late")).toBeTruthy();
    expect(within(daily).getByText(/numbers from Meta are late/)).toBeTruthy();
    expect(sent.textContent).toContain("by email and WhatsApp");
    expect(
      within(monthly).getByRole("button", {
        name: "Remarks on Monthly report, November 2026, Demo",
      }).dataset.to,
    ).toBe(`/reports/${ID}`);
  });

  it("asks for what the filters say, and ignores what is not one", async () => {
    await list({
      brand: "b0000000-0000-4000-8000-000000000001",
      month: "2026-11",
      kind: "monthly",
      state: "open",
    });
    expect(load.reports).toHaveBeenLastCalledWith({
      brandId: "b0000000-0000-4000-8000-000000000001",
      month: "2026-11",
      kind: "monthly",
      statuses: ["waiting", "draft", "approved", "sending"],
    });
    cleanup();
    await list({ brand: "x'; --", kind: "hourly", state: "??" }, []);
    expect(load.reports).toHaveBeenLastCalledWith({});
    expect(screen.getByText("No client report yet")).toBeTruthy();
  });

  it("other roles get the no-access panel and nothing is read", async () => {
    me.role = "team_lead";
    load.reports.mockClear();
    await list();
    expect(
      screen.getByText(/This list is for the Account Managers/),
    ).toBeTruthy();
    expect(load.reports).not.toHaveBeenCalled();
  });

  it("a failed load says so, never an empty list", async () => {
    await list({}, null);
    expect(screen.getByRole("alert").textContent).toContain(
      "could not be loaded",
    );
  });
});

describe("/reports/[id]", () => {
  it("a draft: the box, the numbers as the client reads them, who gets it", async () => {
    await page();
    expect(
      screen.getByLabelText("What this means and what comes next"),
    ).toBeTruthy();
    expect(screen.getByText("12% more than in October")).toBeTruthy();
    expect(screen.getByText("Not available yet.")).toBeTruthy();
    expect(screen.getByText(/Dev Fixture/).textContent).toContain("by email");
    expect(button("Read the numbers again")).toBeTruthy();
    expect(button("Send to the client")).toBeNull();
    expect(button("Approve")).toHaveProperty("disabled", true);
  });

  it("a Team Lead writes, and does not approve or send", async () => {
    me.role = "team_lead";
    await page({ maySend: false });
    expect(
      screen.getByLabelText("What this means and what comes next"),
    ).toBeTruthy();
    expect(button("Approve")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to Demo" })).toBeTruthy();
    cleanup();
    await page({ maySend: false, status: "approved", summary: "Leads grew." });
    expect(button("Send to the client")).toBeNull();
  });

  it("a reader without rights sees the report and no button", async () => {
    await page({ mayWrite: false, maySend: false, summary: "Leads grew." });
    expect(screen.getByText("Leads grew.")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryAllByRole("form")).toHaveLength(0);
  });

  it("approved, sent and not sent: the next step of each", async () => {
    await page({ status: "approved", summary: "Leads grew." });
    expect(button("Send to the client")).toBeTruthy();
    expect(button("Back to draft")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    cleanup();
    const deliveries: ReportDetail["deliveries"] = [
      {
        id: "d1",
        channel: "email",
        state: "sent",
        detail: null,
        sent_at: "2026-12-04T05:00:00Z",
        delivered_at: null,
        read_at: null,
        contact: "Dev",
      },
      {
        id: "d2",
        channel: "whatsapp",
        state: "failed",
        detail: "graph.131026",
        sent_at: null,
        delivered_at: null,
        read_at: null,
        contact: LONG,
      },
    ];
    await page({
      status: "sent",
      sent_at: "2026-12-04T05:00:00Z",
      summary: "x",
      deliveries,
    });
    expect(screen.getByText("WhatsApp cannot reach this number")).toBeTruthy();
    cleanup();
    await page({
      status: "sent",
      sent_at: "2026-12-04T05:00:00Z",
      summary: "x",
      deliveries: [
        deliveries[0],
        { ...deliveries[1], channel: "email", detail: "bounced" },
      ],
    });
    expect(
      screen.getByText(
        "The email came back: this address does not exist or refuses it",
      ),
    ).toBeTruthy();
    expect(button("Send to those who do not have it")).toBeTruthy();
    expect(button("Correct this report")).toBeTruthy();
    cleanup();
    await page({
      status: "sent",
      sent_at: "2026-12-04T05:00:00Z",
      summary: "x",
      deliveries: deliveries.slice(0, 1),
    });
    expect(button("Send to those who do not have it")).toBeNull();
  });

  it("LIVE_CALLS off: the page says that nothing left, and shows what would have", async () => {
    await page({
      kind: "daily",
      status: "not_sent",
      status_note: "sending_off",
      due_at: new Date().toISOString(),
      deliveries: [
        {
          id: "d1",
          channel: "email",
          state: "provider_off",
          detail: "not_live",
          sent_at: null,
          delivered_at: null,
          read_at: null,
          contact: "Dev",
        },
      ],
    });
    expect(screen.getByText(/nothing left the panel/)).toBeTruthy();
    expect(screen.getByText("₹56,000")).toBeTruthy();
    expect(button("Send to those who do not have it")).toBeTruthy();
    expect(button("Correct this report")).toBeNull();
    cleanup();
    await page({
      kind: "daily",
      status: "not_sent",
      due_at: "2026-11-02T02:00:00Z",
    });
    expect(button("Send to those who do not have it")).toBeNull();
  });

  it("one that does not exist and one that is hidden look the same", async () => {
    load.report.mockResolvedValue(null);
    render(await ReportPage({ params: Promise.resolve({ id: ID }) }));
    const hidden = document.body.textContent;
    cleanup();
    render(await ReportPage({ params: Promise.resolve({ id: "nonsense" }) }));
    expect(document.body.textContent).toBe(hidden);
  });
});

describe("the summary box", () => {
  const box = () => screen.getByRole<HTMLTextAreaElement>("textbox");
  const state = () =>
    document
      .querySelector("[data-summary-state]")
      ?.getAttribute("data-summary-state");
  const type = (value: string) =>
    fireEvent.change(box(), { target: { value } });
  const pass = (ms: number) =>
    act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const editor = (start = "", seen: string | null = "v1") => (
    <SummaryEditor id={ID} start={start} seen={seen} mayApprove />
  );

  it("saves by itself within 5 seconds of the first key, also while the person goes on typing", async () => {
    vi.useFakeTimers();
    expect(SAVE_AFTER_MS).toBeLessThanOrEqual(4_500);
    render(editor());
    for (let i = 1; i <= 8; i++) {
      type("a".repeat(i));
      await pass(1_000);
    }
    expect(save.mock.calls.map(([call]) => [call.was, call.summary])).toEqual([
      ["", "aaaa"],
      ["aaaa", "aaaaaaaa"],
    ]);
    expect(state()).toBe("saved");
  });

  it("saves at once when the person leaves the field", async () => {
    vi.useFakeTimers();
    render(editor());
    type("Leads grew.");
    expect(state()).toBe("unsaved");
    expect(button("Approve")).toHaveProperty("disabled", true);
    fireEvent.blur(box());
    await pass(0);
    expect(save).toHaveBeenCalledTimes(1);
    expect(button("Approve")).toHaveProperty("disabled", false);
  });

  it("an old page never writes over newer text: both are shown and the person chooses", async () => {
    vi.useFakeTimers();
    save.mockResolvedValueOnce({ saved: false, newer: "Theirs" });
    const view = render(editor("Old"));
    type("Mine");
    await pass(SAVE_AFTER_MS);
    expect(save).toHaveBeenLastCalledWith({
      id: ID,
      summary: "Mine",
      was: "Old",
    });
    expect(screen.getByText("Theirs")).toBeTruthy();
    expect(box().value).toBe("Mine");
    type("Mine, more");
    await pass(60_000);
    expect(save).toHaveBeenCalledTimes(1); // nothing by itself until they choose
    // The refresh of the page brings the newer text and newer numbers: what was typed stays.
    view.rerender(editor("Theirs", "v2"));
    expect(box().value).toBe("Mine, more");
    fireEvent.click(
      screen.getByRole("button", { name: "Keep my text instead" }),
    );
    await pass(0);
    expect(save).toHaveBeenLastCalledWith({
      id: ID,
      summary: "Mine, more",
      was: "Theirs",
    });
    expect(state()).toBe("saved");
  });

  it("takes the newer text when asked, without a save", async () => {
    vi.useFakeTimers();
    save.mockResolvedValueOnce({ saved: false, newer: "Theirs" });
    render(editor("Old"));
    type("Mine");
    await pass(SAVE_AFTER_MS);
    fireEvent.click(screen.getByRole("button", { name: "Use the newer text" }));
    await pass(60_000);
    expect(box().value).toBe("Theirs");
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("goes on trying when the server cannot be reached, and stops when it is refused", async () => {
    vi.useFakeTimers();
    save.mockRejectedValueOnce(new Error("offline"));
    render(editor());
    type("Text");
    await pass(SAVE_AFTER_MS);
    expect(screen.getByText(/not saved yet. Trying again/)).toBeTruthy();
    await pass(SAVE_AFTER_MS);
    expect([save.mock.calls.length, state()]).toEqual([2, "saved"]);
    save.mockResolvedValue({
      saved: false,
      error: "This report is not a draft any more.",
      final: true,
    });
    type("Text 2");
    await pass(60_000);
    expect(save).toHaveBeenCalledTimes(3);
    expect(
      screen.getByText("This report is not a draft any more."),
    ).toBeTruthy();
    expect(box().value).toBe("Text 2");
  });

  it("shows the newer text when an approval is refused because of it", async () => {
    render(editor("Old"));
    press.mockResolvedValueOnce({ error: "Nothing was approved." } as never);
    save.mockResolvedValueOnce({ saved: false, newer: "Theirs" });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Theirs")).toBeTruthy();
    expect(save).toHaveBeenCalledWith({ id: ID, summary: "Old", was: "Old" });
    expect(state()).toBe("unsaved");
    expect(
      await screen.findByRole("button", { name: "Approve" }),
    ).toHaveProperty("disabled", true); // "Approving" until the answer is in
    fireEvent.click(screen.getByRole("button", { name: "Use the newer text" }));
    expect(box().value).toBe("Theirs");
  });

  it("approves the text and the numbers that are on the page", async () => {
    render(
      editor("Leads grew.\nNext: a reel", "2026-12-02T00:41:00.123456+00:00"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await vi.waitFor(() => expect(press).toHaveBeenCalled());
    const data = (press.mock.calls as unknown as [unknown, FormData][])[0][1];
    expect([data.get("id"), data.get("seen"), data.get("summary")]).toEqual([
      ID,
      "2026-12-02T00:41:00.123456+00:00",
      "Leads grew.\nNext: a reel",
    ]);
  });
});

describe("the brand's Reports tab", () => {
  const tab = async (setup: object, status = "active") => {
    load.reports.mockResolvedValue({ rows: [row()], cut: false });
    load.setup.mockResolvedValue({
      time: "07:30",
      hasNumbers: true,
      recipients: [{ contact_id: "c1", name: "Dev", channel: "whatsapp" }],
      ...setup,
    });
    render(await BrandReports({ brand: { id: "b1", name: "Demo", status } }));
  };

  it("says whether the daily report is on, when it goes and to whom", async () => {
    await tab({});
    expect(screen.getByText(/On: every day at 07:30 India time/)).toBeTruthy();
    expect(
      screen.getByRole("list", { name: "Contacts of the daily report" })
        .textContent,
    ).toBe("Dev by WhatsApp");
    expect(screen.queryByRole("columnheader", { name: "Brand" })).toBeNull();
    cleanup();
    await tab({ recipients: [] });
    expect(screen.getByText(/^Off\. To switch it on/).textContent).toMatch(
      /A contact ticked before 09:30 India time can get a report the same day\. Ticked later, the first one goes out the next day\./,
    );
    cleanup();
    await tab({ hasNumbers: false });
    expect(
      screen.getByText(/no ad account of this brand was read yet/),
    ).toBeTruthy();
    cleanup();
    await tab({}, "paused");
    expect(screen.getByText(/Not sent while the brand is paused/)).toBeTruthy();
  });
});
