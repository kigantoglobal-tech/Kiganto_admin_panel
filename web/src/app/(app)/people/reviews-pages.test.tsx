import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import {
  type ComponentProps,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { readDraft } from "@/components/threads/drafts";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import type { ReviewFacts } from "./_lib/reviews";
import PersonPage from "./[id]/page";
import PeoplePage from "./page";

const requireMe = vi.fn();
vi.mock("@/components/threads/PageRemarksBar", () => ({
  PageRemarksBar: ({ pageKey }: { pageKey: string }) => (
    <p data-page-remarks={pageKey} />
  ),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  redirect: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: () => null,
}));
vi.mock("./_components/JoinerSetupPanel", () => ({
  JoinerSetupPanel: () => null,
}));
vi.mock("./_components/JoinerSetupPanel.actions", () => ({}));
vi.mock("./_components/JoinerApprovalCard", () => ({
  JoinerApprovalWindow: () => null,
}));
vi.mock("./_components/SetupRequestCard", () => ({
  SetupRequestWindow: () => null,
}));

const JAI = "a0000000-0000-4000-8000-000000000010";
const ISHA = "a0000000-0000-4000-8000-000000000009";
const R1 = "50000000-0000-4000-8000-000000000001";
const R2 = "50000000-0000-4000-8000-000000000002";
const NO: ReviewFacts = {
  id: "",
  can_edit: false,
  can_share: false,
  can_acknowledge: false,
  can_correct: false,
  can_manage: false,
  can_cancel: false,
  person_left: false,
  reviewer_ok: true,
  text_version: null,
};
const stored = (over: object = {}) => ({
  id: R1,
  person_id: JAI,
  reviewer_id: ISHA,
  cycle: "2026-Q4",
  version: 1,
  replaces_id: null as string | null,
  due_on: "2020-01-15",
  status: "submitted",
  completed_at: "2027-01-10T05:00:00Z",
  acknowledged_at: null,
  correction_reason: null,
  score: 4.5,
  strengths: "Kept every launch",
  improvements: null,
  goals: [{ goal: "Two launches", due_on: "2027-03-31" }],
  person_comment: null,
  ...over,
});
const person = (id: string, name: string) => ({
  id,
  full_name: `${name} Test`,
  display_name: `${name} T.`,
  work_email: "x@kigantoglobal.test",
  role: "employee",
  unit_id: "u",
  department_id: null,
  manager_id: null,
  employment_status: "active",
});

let reviews: Record<string, unknown>[];
let facts: Partial<ReviewFacts>[];
let kpis: unknown;
let starts: boolean;
let sees: boolean;

function chainFor(table: string) {
  let rows: Record<string, unknown>[] =
    table === "performance_reviews"
      ? reviews
      : table === "people"
        ? [person(ISHA, "Isha"), person(JAI, "Jai")]
        : [];
  const chain: Record<string, unknown> = {
    then: (done: (r: unknown) => unknown) => done({ data: rows, error: null }),
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
  };
  const keep = (test: (row: Record<string, unknown>) => boolean) => {
    rows = rows.filter(test);
    return chain;
  };
  for (const name of ["select", "order", "limit", "not", "is", "range"])
    chain[name] = () => chain;
  chain.eq = (c: string, v: unknown) => keep((r) => !(c in r) || r[c] === v);
  chain.neq = (c: string, v: unknown) => keep((r) => !(c in r) || r[c] !== v);
  chain.in = (c: string, v: unknown[]) =>
    keep((r) => !(c in r) || v.includes(r[c]));
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  reviews = [stored()];
  facts = [];
  starts = false;
  sees = true;
  kpis = {
    live: false,
    taken_at: "2027-01-10T05:00:00Z",
    kpis: [
      {
        code: "EMP-02",
        name: "On time",
        hidden: false,
        unit: "pct",
        direction: "up",
        cadence: "month",
        listed: true,
        active: true,
        weight: 60,
        target: 90,
        measured: true,
        num: 7,
        den: 10,
        value: 70,
        start: "2026-12-01",
        end: "2026-12-31",
        open_until: "2027-01-31",
        complete: true,
        breakdown: null,
        periods: [],
      },
      { code: "ADS-03", name: "CPL", hidden: true },
    ],
  };
  db.from.mockImplementation(chainFor);
  db.rpc.mockImplementation(
    async (name: string, args: { p_ids?: string[] }) => {
      if (name === "can_see_person") return { data: sees, error: null };
      if (name === "can_start_performance_reviews")
        return { data: starts, error: null };
      if (name === "performance_review_kpis")
        return { data: kpis, error: null };
      if (name === "performance_reviewers")
        return { data: [{ id: ISHA, name: "Isha T." }], error: null };
      if (name === "performance_review_facts")
        return {
          data: (args.p_ids ?? []).map((id, i) => ({
            ...NO,
            id,
            ...(facts.find((f) => f.id === id) ?? facts[i]),
          })),
          error: null,
        };
      return { data: false, error: null };
    },
  );
});
afterEach(cleanup);

async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!isValidElement(node)) return node;
  const element = node as ReactElement<{ children?: ReactNode }>;
  if (
    typeof element.type === "function" &&
    element.type.constructor.name === "AsyncFunction"
  )
    return resolve(
      await (element.type as (p: unknown) => Promise<ReactNode>)(element.props),
    );
  // Plain server components may hold async ones.
  const children = element.props.children;
  if (children === undefined) return node;
  const { cloneElement } = await import("react");
  const done = await resolve(children);
  return cloneElement(
    element,
    undefined,
    ...(Array.isArray(done) ? done : [done]),
  );
}
const open = async (page: Promise<ReactNode>) =>
  render(<>{await resolve(await page)}</>);
const people = () =>
  open(PeoplePage({ searchParams: Promise.resolve({ tab: "reviews" }) }));
const profile = (query: Record<string, string> = { tab: "reviews" }) =>
  open(
    PersonPage({
      params: Promise.resolve({ id: JAI }),
      searchParams: Promise.resolve(query),
    } as ComponentProps<typeof PersonPage>),
  );
const review = (id = R1) => profile({ tab: "reviews", review: id });
function as(role: AppRole, id?: string) {
  const me = meFor(role, "social_media");
  if (id) me.person.id = id;
  requireMe.mockResolvedValue(me);
}

describe("/people?tab=reviews", () => {
  it.each(APP_ROLES)("%s has their own reviews", async (role) => {
    as(role, JAI);
    await people();
    const mine = screen.getByRole("table", { name: "My reviews" });
    expect(
      within(mine).getByRole("link", {
        name: "Review of Jai T., Q4 2026 (October to December)",
      }),
    ).toHaveAttribute("href", `/people/${JAI}?tab=reviews&review=${R1}`);
    expect(
      screen.queryByRole("heading", { name: "Reviews of other people" }),
    ).toBeNull();
    expect(screen.queryByRole("form", { name: "Start reviews" })).toBeNull();
  });

  it("the database says who starts reviews", async () => {
    as("hr");
    starts = true;
    await people();
    const form = screen.getByRole("form", { name: "Start reviews" });
    expect(within(form).getByLabelText("Period")).toBeInTheDocument();
    expect(within(form).getByLabelText("Whose review")).toHaveTextContent(
      "Everyone who does not have one yet",
    );
  });

  it("a manager sees what to write, what is overdue and how far everybody is", async () => {
    as("team_lead", ISHA);
    reviews = [
      stored({ status: "draft", completed_at: null }),
      stored({ id: R2, cycle: "2026-Q3" }),
    ];
    facts = [{ id: R1, can_edit: true, can_share: true }];
    await people();
    const write = screen.getByRole("table", { name: "Reviews to write" });
    expect(within(write).getAllByRole("row")).toHaveLength(2);
    expect(within(write).getByText(/^Overdue by \d+ days$/)).toBeVisible();
    expect(screen.getByText(/^Q3 2026/, { selector: "li span" })).toBeVisible();
    const lines = screen.getByRole("list", { name: "Progress by period" });
    expect(lines).toHaveTextContent("0 of 1 shared, 0 acknowledged, 1 overdue");
    expect(lines).toHaveTextContent("1 of 1 shared, 0 acknowledged");
  });

  it("an overdue draft older than the newest 300 is still there (L-5)", async () => {
    as("team_lead", ISHA);
    const old = stored({ status: "draft", completed_at: null });
    const history = Array.from({ length: 300 }, (_, i) =>
      stored({ id: `h${i}`, person_id: `p${i}` }),
    );
    db.from.mockImplementation((table: string) => {
      const chain = chainFor(table);
      if (table !== "performance_reviews") return chain;
      let drafts = false;
      const eq = chain.eq as (c: string, v: unknown) => unknown;
      chain.eq = (c: string, v: unknown) => {
        if (c === "status" && v === "draft") drafts = true;
        eq(c, v);
        return chain;
      };
      chain.then = (done: (r: unknown) => unknown) =>
        done({ data: drafts ? [old] : history, error: null });
      return chain;
    });
    await people();
    const write = screen.getByRole("table", { name: "Reviews to write" });
    expect(within(write).getByText(/^Overdue by/)).toBeVisible();
    expect(
      screen.getByRole("list", { name: "Progress by period" }),
    ).toHaveTextContent("1 overdue");
    expect(screen.getByText(/counts of older periods/)).toBeVisible();
  });

  it("the lists read no text of a review", async () => {
    as("hr");
    const seen: string[] = [];
    db.from.mockImplementation((table: string) => {
      const chain = chainFor(table);
      chain.select = (columns: string) => {
        if (table === "performance_reviews") seen.push(columns);
        return chain;
      };
      return chain;
    });
    await people();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.join(" ")).not.toMatch(
      /strengths|improvements|goals|score|comment|reason|snapshot|\*/,
    );
  });

  it("says who cannot finish a draft", async () => {
    as("hr");
    reviews = [stored({ status: "draft", completed_at: null })];
    facts = [{ id: R1, reviewer_ok: false }];
    await people();
    expect(
      screen.getByText(/Isha T\. is not their manager any more/),
    ).toBeVisible();
  });

  it("a failed read is said, never shown as no reviews", async () => {
    as("employee", JAI);
    db.rpc.mockImplementation(async () => ({
      data: null,
      error: { message: "x" },
    }));
    await people();
    expect(screen.getByText(/Your reviews could not be loaded/)).toBeVisible();
    expect(screen.queryByText("No review was shared with you yet.")).toBeNull();
  });
});

describe("/people/[id]?tab=reviews", () => {
  it("the tab is there for whoever sees the person or reads a review of theirs", async () => {
    as("employee");
    sees = false;
    reviews = [];
    await profile({});
    expect(screen.queryByRole("link", { name: "Reviews" })).toBeNull();
    cleanup();
    reviews = [stored()];
    await profile({});
    expect(screen.getByRole("link", { name: "Reviews" })).toBeVisible();
  });

  it("the person reads the review, the frozen numbers, and acknowledges it", async () => {
    as("employee", JAI);
    facts = [{ id: R1, can_acknowledge: true }];
    await review();
    expect(
      screen.getByRole("heading", {
        name: "Review of Jai T., Q4 2026 (October to December)",
      }),
    ).toBeVisible();
    expect(screen.getByText("4.5 of 5")).toBeVisible();
    expect(screen.getByText("Kept every launch")).toBeVisible();
    expect(screen.getByText("Nothing was written.")).toBeVisible();
    expect(screen.getByText(/Two launches/)).toHaveTextContent("31 Mar");
    const table = screen.getByRole("table", {
      name: "KPI numbers of the period",
    });
    expect(within(table).getByText("70%")).toBeVisible();
    expect(within(table).getAllByText("Not shown to you").length).toBe(4);
    // M-2: the frame scrolls, so the keyboard stops at it.
    const frame = screen.getByRole("region", {
      name: "KPI numbers of the period",
    });
    expect(frame).toBe(table.parentElement);
    expect(frame).toHaveClass("relative", "overflow-x-auto");
    expect(frame).toHaveAttribute("tabindex", "0");
    const list = screen.getByRole("region", { name: "Performance reviews" });
    expect(list).toHaveAttribute("tabindex", "0");
    // L-2 and L-4: of which month it is, and that it was not final.
    expect(within(table).getByText(/^month until .*31 Dec/)).toBeVisible();
    expect(within(table).getByText("was not final")).toBeVisible();
    expect(
      screen.getByText(
        /were not final on the day the review was shared.*31 Jan/,
      ),
    ).toBeVisible();
    expect(screen.getByText(/when the review was shared/)).toBeVisible();
    // Half a comment survives leaving the page.
    fireEvent.change(screen.getByLabelText("Your comment (optional)"), {
      target: { value: "Thank y" },
    });
    expect(readDraft(JAI, `review:${R1}`)).toBe("Thank y");
    expect(
      screen.getByRole("button", { name: "I have read this review" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("form", { name: "Correct the review" }),
    ).toBeNull();
    expect(
      screen.queryByRole("group", { name: /^Write the review/ }),
    ).toBeNull();
  });

  it("a review that is not open to the reader gives nothing away", async () => {
    as("employee", JAI);
    reviews = [];
    await review(R2);
    expect(
      screen.getByRole("heading", { name: "This review is not open to you" }),
    ).toBeVisible();
    expect(screen.queryByText(/Kept every launch/)).toBeNull();
  });

  it("the reviewer writes a draft, with the goals of last time beside it", async () => {
    as("team_lead", ISHA);
    kpis = { live: true, kpis: [] };
    reviews = [
      stored({ status: "draft", completed_at: null }),
      stored({ id: R2, cycle: "2026-Q3" }),
    ];
    facts = [{ id: R1, can_edit: true, can_share: true, text_version: "v1" }];
    await review();
    expect(
      screen.getByRole("group", { name: "Write the review of Jai T." }),
    ).toBeVisible();
    expect(screen.getByLabelText("What went well")).toHaveValue(
      "Kept every launch",
    );
    expect(
      screen.getByRole("heading", { name: /^Goals from Q3 2026/ }),
    ).toBeVisible();
    expect(screen.queryByRole("form", { name: /due day/ })).toBeNull();
  });

  it("HR hands a draft over or cancels it, and is told who shares it", async () => {
    as("hr");
    reviews = [stored({ status: "draft", completed_at: null })];
    facts = [
      {
        id: R1,
        can_edit: true,
        can_manage: true,
        can_cancel: true,
        text_version: "v1",
      },
    ];
    await review();
    const form = screen.getByRole("form", { name: "Reviewer and due day" });
    expect(within(form).getByLabelText("Reviewer")).toHaveValue(ISHA);
    expect(
      screen.getByText("Isha T. is the reviewer and shares it."),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Cancel the review" }));
    expect(
      screen.getByRole("form", { name: "Cancel the review" }),
    ).toHaveTextContent("can no longer be shared");
  });

  it("an older version says what replaced it; the newer one says what it corrects", async () => {
    as("team_lead", ISHA);
    reviews = [
      stored({
        id: R2,
        version: 2,
        replaces_id: R1,
        correction_reason: "Wrong month",
      }),
      // Cancelled before the first one was started: also a version 1 (L-3).
      stored({
        id: "50000000-0000-4000-8000-000000000003",
        status: "cancelled",
      }),
      stored({
        status: "acknowledged",
        acknowledged_at: "2027-01-12T05:00:00Z",
        person_comment: "Thanks",
      }),
    ];
    facts = [{ id: R2, can_correct: true }];
    await review(R1);
    expect(screen.getByText(/This version was replaced by/)).toBeVisible();
    expect(screen.getByText("Thanks")).toBeVisible();
    expect(
      screen.queryByRole("form", { name: "Correct the review" }),
    ).toBeNull();
    cleanup();
    await review(R2);
    expect(screen.getByText(/Wrong month/)).toBeVisible();
    expect(screen.getByRole("link", { name: "version 1" })).toHaveAttribute(
      "href",
      `/people/${JAI}?tab=reviews&review=${R1}`,
    );
    expect(
      screen.getByRole("form", { name: "Correct the review" }),
    ).toBeInTheDocument();
  });
});
