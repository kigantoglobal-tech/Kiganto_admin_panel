import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import {
  type HomeRecord,
  readTogether,
  type SectionAnswer,
  TILES_AT_ONCE,
} from "./data";
import { ROLE_SECTIONS, sectionOf, type TileId } from "./tiles";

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
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
  notFound: () => {
    throw new Error("NOT FOUND");
  },
}));

const { TileSection } = await import("./TileSection");
const { BranchNumbers, DepartmentNumbers, QuietSection } =
  await import("./MoreForYou");
const { UnitCards } = await import("./UnitCards");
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

describe("a section in full: what waits for my decision", () => {
  it("asks once, and shows only the kinds that wait, a new kind too, with the first records", async () => {
    says(
      answer({
        tiles: {
          approvals: { ...num(3), keys: { sow: num(2), brand_new: num(1) } },
        },
        rows: [
          record({ key: "sow", at: "2026-12-12T06:30:00Z", who: "Dev S." }),
          record({ id: "o2", key: "brand_new", label: null }),
        ],
      }),
    );
    render(<>{await TileSection({ ctx, id: "approvals" })}</>);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("home_section", {
      p_tiles: ["approvals"],
      p_list: "approvals",
      p_key: undefined,
      p_rows: 5,
    });
    expect(
      [...document.querySelectorAll("[data-count]")].map((el) =>
        el.getAttribute("data-count"),
      ),
    ).toEqual(["approvals:sow", "approvals:brand_new"]);
    const rows = within(
      screen.getByRole("list", {
        name: "Waiting for my decision: waiting longest",
      }),
    ).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("From Dev S.");
    expect(rows[0].querySelector("[data-badge]")).toHaveAttribute(
      "data-badge",
      "opportunity:o1",
    );
    expect(rows[1]).toHaveTextContent("Opportunity");
  });

  it("says that nothing waits, and is left out for people who seldom have any and for other roles", async () => {
    says(answer({ tiles: { approvals: { ...num(0), keys: {} } } }));
    render(<>{await TileSection({ ctx, id: "approvals" })}</>);
    expect(
      screen.getByText("Nothing waits for your decision."),
    ).toBeInTheDocument();
    cleanup();
    render(<>{await TileSection({ ctx, id: "approvals-some" })}</>);
    expect(document.querySelector("[data-home-section]")).toBeNull();
    says(answer({}));
    render(<>{await TileSection({ ctx, id: "approvals" })}</>);
    expect(document.querySelector("[data-home-section]")).toBeNull();
  });

  it("says it could not be loaded, without a number (G-10)", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    render(<>{await TileSection({ ctx, id: "approvals" })}</>);
    expect(
      screen.getByText(
        "These numbers could not be loaded. Try again in a moment.",
      ),
    ).toBeInTheDocument();
    expect(document.querySelector("[data-count]")).toBeNull();
  });
});

describe("a line of More for you", () => {
  it("has the parts that are not 0, the money, what is missing and the longest wait", async () => {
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
      }),
    );
    render(await QuietSection({ ctx, id: "pipeline" }));
    // No list: only the numbers are asked for.
    expect(rpc.mock.calls[0][1]).toMatchObject({
      p_tiles: ["pipeline"],
      p_list: undefined,
    });
    const c1 = tile("pipeline:c1")!;
    expect(c1).toHaveAttribute("href", "/home/pipeline?key=c1");
    expect(c1).toHaveAttribute("data-value", "3");
    expect(c1).toHaveTextContent(
      "3 C1 (₹90L a month, 1 without an amount, longest 12 days)",
    );
    expect(tile("pipeline:lead")).toBeNull();
  });

  it("keeps plain numbers together, also a 0, and gives a number with parts its own line", async () => {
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
    render(await QuietSection({ ctx, id: "sales-waiting" }));
    const plain = screen.getByRole("group", { name: "Waiting in sales" });
    expect(
      within(plain)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(["/home/leads-unrouted", "/home/calls-unowned"]);
    expect(tile("calls-unowned")).toHaveAttribute("data-value", "0");
    expect(tile("invoices-to-send:late")).toHaveAttribute("data-value", "1");
    expect(
      screen.getByRole("group", { name: "SOWs not signed" }),
    ).toHaveTextContent("None.");
  });

  it("is left out when it is another role's, and says when it could not be loaded", async () => {
    says(answer({}));
    render(<>{await QuietSection({ ctx, id: "reports" })}</>);
    expect(document.querySelector("[data-home-section]")).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    render(<>{await QuietSection({ ctx, id: "reports" })}</>);
    expect(
      screen.getByRole("group", { name: "Client reports due" }),
    ).toHaveTextContent("could not be loaded");
  });
});

describe("side by side", () => {
  it("lines read together are one call for each 20 numbers; only the lines of a failed call say so", async () => {
    const all = [
      ...ROLE_SECTIONS.digital_marketing_head.flatMap(
        (id) => sectionOf(id).tiles,
      ),
    ];
    const first = [...new Set(all)].slice(0, 20);
    rpc.mockImplementation(async (_: string, args: { p_tiles: TileId[] }) =>
      args.p_tiles[0] === first[0]
        ? {
            data: answer({
              tiles: Object.fromEntries(
                args.p_tiles.map((id) => [id, { ...num(1), keys: {} }]),
              ),
            }),
            error: null,
          }
        : { data: null, error: { message: "timeout" } },
    );
    const read = readTogether(all);
    expect((await read([first[0]]))?.tiles[first[0]]?.n).toBe(1);
    expect((await read([first[1], first[2]]))?.tiles).toHaveProperty(first[2]);
    expect(rpc).toHaveBeenCalledTimes(
      Math.ceil(new Set(all).size / TILES_AT_ONCE),
    );
    // One number of it was not read.
    expect(await readTogether([...first, "x" as TileId])(["x" as TileId])).toBe(
      null,
    );
  });

  it("the departments have the same numbers, a real 0 for one without work", async () => {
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
    render(await DepartmentNumbers());
    expect(tile("dept-overdue:seo")).toHaveAttribute("data-value", "2");
    expect(tile("dept-overdue:influencer")).toHaveAttribute("data-value", "0");
    // Not answered is not 0.
    expect(tile("dept-handoffs:seo")).toBeNull();
    expect(screen.getAllByText("Not loaded")).toHaveLength(2);
    expect(
      screen.getByRole("link", { name: "Scorecard of SEO" }),
    ).toHaveAttribute("href", "/kpis?department=d1");
  });

  it("the branches have alerts by severity, brands by health and the money, and what is outside them", async () => {
    says(
      answer({
        units: [
          { id: "id-agency", code: "agency", name: "Kiganto Agency" },
          { id: "id-studio", code: "studio", name: "Kiganto Studio" },
        ],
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
    );
    render(<>{await BranchNumbers({ ctx })}</>);
    const cell = (key: string) => tile(key)!.closest("td");
    expect(tile("unit-alerts:agency")).toHaveAttribute("data-value", "3");
    expect(cell("unit-alerts:agency")).toHaveTextContent("31 high, 2 low");
    expect(cell("unit-brands:agency")).toHaveTextContent(
      "31 red, 2 not reviewed",
    );
    expect(cell("unit-pipeline:agency")).toHaveTextContent(
      "₹2.5L a month, 1 without an amount",
    );
    expect(cell("unit-revenue:studio")).toHaveTextContent(
      "no monthly fee of its own",
    );
    expect(tile("unit-overdue:studio")).toHaveAttribute("data-value", "0");
    expect(tile("unit-overdue:other")).toHaveAttribute("data-value", "1");
    expect(
      screen.getByRole("link", { name: "Scorecard of Kiganto Agency" }),
    ).toHaveAttribute("href", "/kpis?unit=id-agency");
  });
});

describe("the branch cards", () => {
  const card = async (unit: object) => {
    says(
      answer({
        units: [{ id: "u", code: "studio", name: "Kiganto Studio" }],
        tiles: {
          "unit-people": { ...num(0), keys: {} },
          "unit-revenue": { ...num(1), keys: { studio: num(1, unit) } },
          "unit-overdue": { ...num(0), keys: {} },
        },
      }),
    );
    render(<>{await UnitCards()}</>);
    return screen.getByRole("listitem");
  };

  it("say what is not known: a fee without an amount, a number that was not answered", async () => {
    expect(await card({ missing: 1 })).toHaveTextContent("Fees not recorded");
    // Not answered: no 0.
    expect(tile("unit-brands:studio")).toHaveTextContent("brands not loaded");
    cleanup();
    expect(await card({ amount: 500000_00, missing: 2 })).toHaveTextContent(
      "₹5L / month",
    );
    expect(screen.getByRole("listitem")).toHaveTextContent(
      "2 fees without an amount",
    );
  });

  it("are left out for another role, and say when they could not be read", async () => {
    says(answer({}));
    render(<>{await UnitCards()}</>);
    expect(screen.queryByText("Business units")).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    render(<>{await UnitCards()}</>);
    expect(
      screen.getByText(/^The numbers of the branches could not be loaded/),
    ).toBeInTheDocument();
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
