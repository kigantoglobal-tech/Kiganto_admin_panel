import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { HomeRecord, SectionAnswer } from "./data";

const requireMe = vi.fn();
const rpc = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: (...args: unknown[]) => rpc(...args) }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: (p: { recordType: string; recordId: string | null }) => (
    <button type="button" data-badge={`${p.recordType}:${p.recordId}`} />
  ),
}));
vi.mock("@/components/threads/KpiRemarkButton", () => ({
  KpiRemarkButton: (p: { ownerId: string; code: string }) => (
    <button type="button" data-kpi-badge={`${p.code}:${p.ownerId}`} />
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
  notFound: () => {
    throw new Error("NOT FOUND");
  },
}));

const { TileSection } = await import("./TileSection");
const { Departments } = await import("./Departments");
const { UnitGrid } = await import("./UnitGrid");
const { default: HomeRecordsPage } =
  await import("@/app/(app)/home/[tile]/page");

const now = new Date("2026-12-24T06:30:00Z");
const ctx = { me: meFor("sales_head"), now, today: "2026-12-24" };
const num = (n: number, more: object = {}) => ({
  n,
  amount: null,
  missing: 0,
  oldest: null,
  ...more,
});
const record = (more: Partial<HomeRecord>): HomeRecord => ({
  type: "opportunity",
  id: "o1",
  key: null,
  at: null,
  amount: null,
  missing: false,
  who: null,
  label: "OPP-1 · Demo",
  path: "/sales/OPP-1",
  ...more,
});
const answer = (more: Partial<SectionAnswer>): SectionAnswer => ({
  tiles: {},
  rows: [],
  units: null,
  departments: null,
  ...more,
});
const says = (data: unknown) => rpc.mockResolvedValue({ data, error: null });
const tile = (key: string) => document.querySelector(`[data-count="${key}"]`);

beforeEach(() => {
  requireMe.mockReset().mockResolvedValue(ctx.me);
  rpc.mockReset();
});
afterEach(cleanup);

describe("a section", () => {
  it("asks once and shows each part with its list, the money, what is missing and the longest wait", async () => {
    says(
      answer({
        tiles: {
          pipeline: {
            ...num(4),
            keys: {
              c1: num(3, {
                amount: 9000000_00,
                missing: 1,
                oldest: "2026-12-12T06:30:00Z",
              }),
              proposal: num(1),
            },
          },
        },
        rows: [
          record({ key: "c1", at: "2026-12-12T06:30:00Z", amount: 5_00 }),
          record({ id: "o2", key: "proposal", missing: true, label: null }),
        ],
      }),
    );
    render(await TileSection({ ctx, id: "pipeline" }));
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("home_section", {
      p_tiles: ["pipeline"],
      p_list: "pipeline",
      p_key: undefined,
      p_rows: 5,
    });
    const c1 = tile("pipeline:c1")!;
    expect(c1).toHaveAttribute("href", "/home/pipeline?key=c1");
    expect(c1).toHaveAttribute("data-value", "3");
    expect(c1).toHaveTextContent(
      "₹90L a month, 1 without an amount, longest 12 days",
    );
    // A stage nobody is in is a real 0, with its list.
    expect(tile("pipeline:lead")).toHaveAttribute("data-value", "0");
    const rows = within(
      screen.getByRole("list", { name: /Pipeline by stage/ }),
    ).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("₹5");
    expect(rows[0].querySelector("[data-badge]")).toHaveAttribute(
      "data-badge",
      "opportunity:o1",
    );
    expect(rows[1]).toHaveTextContent("No expected value");
    expect(rows[1]).toHaveTextContent("Opportunity");
  });

  it("says it could not be loaded, without a number (G-10)", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    render(await TileSection({ ctx, id: "pipeline" }));
    expect(
      screen.getByText(
        "These numbers could not be loaded. Try again in a moment.",
      ),
    ).toBeInTheDocument();
    expect(document.querySelector("[data-count]")).toBeNull();
  });

  it("is left out when the database answers none of its tiles: another role's, or a module without data", async () => {
    says(answer({}));
    render(<>{await TileSection({ ctx, id: "reports" })}</>);
    expect(document.querySelector("[data-home-section]")).toBeNull();
  });

  it("says in words that nothing waits, and is left out for people who seldom have any", async () => {
    says(answer({ tiles: { approvals: { ...num(0), keys: {} } } }));
    render(<>{await TileSection({ ctx, id: "approvals" })}</>);
    expect(
      screen.getByText("Nothing waits for your decision."),
    ).toBeInTheDocument();
    cleanup();
    render(<>{await TileSection({ ctx, id: "approvals-some" })}</>);
    expect(document.querySelector("[data-home-section]")).toBeNull();
  });

  it("puts plain numbers in one row and parted ones under their name", async () => {
    says(
      answer({
        tiles: {
          "leads-unrouted": { ...num(2), keys: {} },
          "calls-unowned": { ...num(0), keys: {} },
          "invoices-to-send": { ...num(1), keys: { late: num(1) } },
          "sows-unsigned": { ...num(0), keys: {} },
        },
      }),
    );
    render(await TileSection({ ctx, id: "sales-waiting" }));
    const plain = screen.getByRole("group", { name: "Waiting in sales" });
    expect(
      within(plain)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(["/home/leads-unrouted", "/home/calls-unowned"]);
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "Invoices to send this month",
      }),
    ).toBeInTheDocument();
    expect(tile("invoices-to-send:late")).toHaveAttribute("data-value", "1");
    expect(screen.getByText("None.")).toBeInTheDocument();
  });

  it("shows only the kinds of decisions that wait, a new kind too", async () => {
    says(
      answer({
        tiles: {
          approvals: { ...num(3), keys: { sow: num(2), brand_new: num(1) } },
        },
      }),
    );
    render(<>{await TileSection({ ctx, id: "approvals" })}</>);
    expect(
      [...document.querySelectorAll("[data-count]")].map((el) =>
        el.getAttribute("data-count"),
      ),
    ).toEqual(["approvals:sow", "approvals:brand_new"]);
  });

  it("says that ad accounts were not read, beside the ones that were", async () => {
    says(
      answer({
        tiles: {
          "ad-spend": {
            ...num(2, { missing: 1 }),
            keys: { over: num(1, { amount: 104 }), not_read: num(1) },
          },
        },
        rows: [
          record({
            type: "ad_account",
            id: "a",
            key: "not_read",
            missing: true,
            label: "Demo ads",
            path: "/agency/ads/a",
          }),
        ],
      }),
    );
    render(await TileSection({ ctx, id: "ad-spend" }));
    expect(
      screen.getByRole("link", { name: "1 Not read in the last 3 hours" }),
    ).toHaveAttribute("href", "/home/ad-spend?key=not_read");
    expect(tile("ad-spend:over")).not.toHaveTextContent("₹");
  });
});

describe("the departments side by side", () => {
  it("shows the same numbers for each, a real 0 for one without work", async () => {
    says(
      answer({
        tiles: {
          "dept-overdue": { ...num(2), keys: { seo: num(2) } },
          "dept-review": { ...num(0), keys: {} },
          "dept-alerts": { ...num(0), keys: {} },
        },
        departments: [
          { id: "d1", code: "seo", name: "SEO" },
          { id: "d2", code: "influencer", name: "Influencer" },
        ],
      }),
    );
    render(await Departments({ title: "Agency departments" }));
    expect(tile("dept-overdue:seo")).toHaveAttribute("data-value", "2");
    expect(tile("dept-overdue:influencer")).toHaveAttribute("data-value", "0");
    // Not answered is not 0.
    expect(tile("dept-handoffs:seo")).toHaveTextContent("Not loaded");
    expect(
      screen.getByRole("link", { name: "Scorecard of SEO" }),
    ).toHaveAttribute("href", "/kpis?department=d1");
  });
});

describe("the four units", () => {
  const unit = (code: string, name: string) => ({
    id: `id-${code}`,
    code,
    name,
    tagline: null,
  });
  const units = [
    unit("agency", "Kiganto Agency"),
    unit("studio", "Kiganto Studio"),
    unit("ai_studio", "Kiganto AI"),
    unit("tech", "Kiganto Tech"),
  ];
  const kpi = {
    code: "BH-01",
    name: "Business-unit delivery",
    formula: "",
    unit: "pct",
    direction: "up",
    cadence: "week",
    measurement_id: "m",
    actual: 75,
    numerator: 3,
    denominator: 4,
    data_complete: true,
    breakdown: null,
    hidden: false,
    active: false,
    target: null,
    past: [],
    running: true,
  };
  const both = (section: unknown, kpis: unknown) =>
    rpc.mockImplementation(async (name: string) =>
      name === "home_section"
        ? { data: section, error: null }
        : { data: kpis, error: null },
    );

  it("are four like cards: KPIs, brands by health, alerts by severity, pipeline and fees", async () => {
    both(
      answer({
        units,
        tiles: {
          "unit-overdue": {
            ...num(5),
            keys: { agency: num(4), other: num(1) },
          },
          "unit-alerts": {
            ...num(3),
            keys: { "agency:high": num(1), "agency:low": num(2) },
          },
          "unit-brands": {
            ...num(3),
            keys: { "agency:red": num(1), "agency:not_reviewed": num(2) },
          },
          "unit-pipeline": {
            ...num(2),
            keys: { agency: num(2, { amount: 250000_00, missing: 1 }) },
          },
          "unit-revenue": {
            ...num(1),
            keys: { agency: num(1, { amount: 100000_00 }), studio: num(1) },
          },
        },
      }),
      [
        {
          scope: "unit",
          scope_code: "agency",
          scope_id: "id-agency",
          code: "BH-01",
          name: "Business-unit delivery",
          kpi,
        },
        {
          scope: "unit",
          scope_code: "studio",
          scope_id: "id-studio",
          code: "BH-01",
          name: "Business-unit delivery",
          kpi: null,
        },
      ],
    );
    render(<>{await UnitGrid({ ctx: { ...ctx, me: meFor("founder") } })}</>);
    expect(rpc).toHaveBeenCalledTimes(2);
    const cards = within(screen.getByRole("list", { name: "Business units" }))
      .getAllByRole("listitem")
      .filter((li) => li.hasAttribute("data-unit"));
    expect(cards.map((c) => c.getAttribute("data-unit"))).toEqual([
      "agency",
      "studio",
      "ai_studio",
      "tech",
    ]);
    // The square of the menu beside each name.
    expect(
      cards.map((c) => [
        c.querySelector("[data-branch]")?.getAttribute("data-branch"),
        within(c).getByRole("heading", { level: 3 }).textContent,
      ]),
    ).toEqual([
      ["agency", "Kiganto Agency"],
      ["studio", "Kiganto Studio"],
      ["ai_studio", "Kiganto AI"],
      ["tech", "Kiganto Tech"],
    ]);
    expect(tile("unit-alerts:agency")).toHaveAttribute("data-value", "3");
    expect(tile("unit-alerts:agency")).toHaveTextContent(
      "0 critical, 1 high, 0 medium, 2 low",
    );
    expect(tile("unit-brands:agency")).toHaveTextContent(
      "1 red, 2 not reviewed",
    );
    expect(tile("unit-pipeline:agency")).toHaveTextContent(
      "₹2.5L a month, 1 without an amount",
    );
    expect(tile("unit-revenue:agency")).toHaveAttribute(
      "href",
      "/home/unit-revenue?key=agency",
    );
    expect(tile("unit-revenue:studio")).toHaveTextContent(
      "no monthly fee of its own",
    );
    expect(tile("unit-overdue:tech")).toHaveAttribute("data-value", "0");
    expect(tile("unit-overdue:other")).toHaveAttribute("data-value", "1");
    const delivery = document.querySelector('[data-unit-kpi="agency:BH-01"]')!;
    expect(delivery).toHaveTextContent("75%");
    expect(delivery).toHaveTextContent("Tracking only, still running");
    expect(within(delivery as HTMLElement).getByRole("link")).toHaveAttribute(
      "href",
      "/kpis/BH-01/unit/id-agency",
    );
    expect(delivery.querySelector("[data-kpi-badge]")).not.toBeNull();
    expect(
      document.querySelector('[data-unit-kpi="studio:BH-01"]'),
    ).toHaveTextContent("Not measured yet");
    for (const card of cards)
      expect(card.querySelector('[data-badge="page:null"]')).not.toBeNull();
  });

  it("say what could not be read, and are left out for another role", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    render(<>{await UnitGrid({ ctx })}</>);
    expect(
      screen.getByText(
        "The unit numbers could not be loaded. Try again in a moment.",
      ),
    ).toBeInTheDocument();
    cleanup();
    both(answer({}), []);
    render(<>{await UnitGrid({ ctx })}</>);
    expect(screen.queryByText("Business units")).toBeNull();
  });
});

describe("the list behind a number", () => {
  const open = async (name: string, query: Record<string, string> = {}) =>
    render(
      await HomeRecordsPage({
        params: Promise.resolve({ tile: name }),
        searchParams: Promise.resolve(query),
      }),
    );

  it("lists the records of a part, with the total, the amount and the next page", async () => {
    says({
      total: 26,
      amount: 1234_56,
      missing: 2,
      from: 0,
      rows: [
        record({
          type: "invoice",
          key: "overdue",
          at: "2026-12-19T18:30:00Z",
          amount: 100_00,
          who: "Harish",
          label: "Demo · invoice 7",
          path: "/billing/7",
        }),
      ],
    });
    await open("invoices-unpaid", { key: "overdue" });
    expect(rpc).toHaveBeenCalledWith("home_records", {
      p_tile: "invoices-unpaid",
      p_key: "overdue",
      p_from: 0,
      p_limit: 25,
    });
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Unpaid invoices: Past the due date",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /26 records, 1 to 1 shown\. ₹1,234\.56 in all, without the 2/,
      ),
    ).toBeInTheDocument();
    const row = screen.getByRole("listitem");
    // A day, not a moment: midnight in India is said without a time.
    expect(row).toHaveTextContent(/Due .*20 Dec/);
    expect(row).not.toHaveTextContent("12:00 am");
    expect(row).toHaveTextContent("Account Manager Harish");
    expect(screen.getByRole("link", { name: "More records" })).toHaveAttribute(
      "href",
      "/home/invoices-unpaid?key=overdue&from=25",
    );
    expect(screen.queryByRole("link", { name: "Earlier records" })).toBeNull();
  });

  it("says of a fee that it is not split, and of a line that it has none of its own", async () => {
    says({
      total: 2,
      amount: 300000_00,
      missing: 0,
      from: 0,
      rows: [
        record({
          type: "contract",
          key: "other",
          amount: 300000_00,
          label: "Demo · contract 7, not split by service",
        }),
        record({
          type: "contract_service",
          id: "l",
          key: "agency",
          label: "Demo · SEO",
        }),
      ],
    });
    await open("unit-revenue");
    const [rest, line] = screen.getAllByRole("listitem");
    expect(rest).toHaveTextContent("not split by service");
    expect(rest).toHaveTextContent("₹3,00,000");
    expect(line).toHaveTextContent("No monthly fee of its own");
    expect(line).not.toHaveTextContent("No fee recorded");
  });

  it("goes no further down than the database counts, and says there is nothing there", async () => {
    says({ total: 3, amount: null, missing: 0, from: 1_000_000, rows: [] });
    await open("my-open", { from: "99999999999" });
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_from: 1_000_000 });
    expect(
      screen.getByText("There are no records this far down."),
    ).toBeInTheDocument();
  });

  it("tells a number of another role, a failure and an empty list apart", async () => {
    says(null);
    await open("unit-revenue");
    expect(
      screen.getByRole("heading", { name: "You do not have access to this" }),
    ).toBeInTheDocument();
    cleanup();
    rpc.mockResolvedValue({ data: null, error: { message: "x" } });
    await open("my-open");
    expect(
      screen.getByText("These records could not be loaded"),
    ).toBeInTheDocument();
    cleanup();
    says({ total: 0, amount: null, missing: 0, from: 0, rows: [] });
    await open("my-open");
    expect(screen.getByText("Nothing is counted here now")).toBeInTheDocument();
  });

  it("does not know another name or a made-up part", async () => {
    await expect(open("constructor")).rejects.toThrow("NOT FOUND");
    await expect(open("my-open", { key: "a'b" })).rejects.toThrow("NOT FOUND");
    expect(rpc).not.toHaveBeenCalled();
  });
});
