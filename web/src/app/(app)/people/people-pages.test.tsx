import { prerender } from "react-dom/static";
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
import { APP_ROLES, type AppRole } from "@/lib/enums";
import type { LeaveRow } from "./_lib/model";
import PersonPage from "./[id]/page";
import PeoplePage from "./page";

const requireMe = vi.fn();
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => (
    <p data-page-remarks={pageKey} />
  ),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const db = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <span data-badge="">{label}</span>
  ),
}));
vi.mock("./_components/JoinerSetupPanel", () => ({
  JoinerSetupPanel: ({ closeHref }: { closeHref: string }) => (
    <aside data-panel={closeHref} />
  ),
}));
vi.mock("./_components/JoinerSetupPanel.actions", () => ({}));
vi.mock("./_components/JoinerApprovalCard", () => ({
  JoinerApprovalWindow: () => <div data-approval="" />,
}));
vi.mock("./_components/SetupRequestCard", () => ({
  SetupRequestWindow: () => <div data-setup-request="" />,
}));

const JAI = "a0000000-0000-4000-8000-000000000010";
const ISHA = "a0000000-0000-4000-8000-000000000009";
const UNIT = "b0000000-0000-4000-8000-000000000001";
const DEPT = "c0000000-0000-4000-8000-000000000001";
const PHONE = "+91 00000 40699";

const person = (id: string, name: string, over: object = {}) => ({
  id,
  full_name: `${name} Test`,
  display_name: `${name} T.`,
  work_email: `${name.toLowerCase()}.test@kigantoglobal.test`,
  role: "employee",
  designation: null,
  unit_id: UNIT,
  department_id: DEPT,
  manager_id: null,
  employment_status: "active",
  employment_type: "full_time",
  employee_code: "KG-0010",
  joined_on: "2027-01-04",
  exit_on: null,
  probation_ends_on: null,
  work_phone: null,
  location: null,
  daily_update_required: true,
  capacity_points_per_week: null,
  working_days: [1, 2, 3, 4, 5, 6],
  ...over,
});
let tables: Record<string, unknown[]>;
let sees: boolean;
let manages: boolean;
let isHrCaller: boolean;

/** Answers per table; .eq("id"), .eq("status") and .neq/.eq("person_id") filter, as the pages rely on them. */
function chainFor(table: string) {
  let rows = tables[table] ?? [];
  const chain: Record<string, unknown> = {
    then: (done: (r: unknown) => unknown) => done({ data: rows, error: null }),
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
  };
  const keep = (test: (row: Record<string, unknown>) => boolean) => {
    rows = rows.filter((r) => test(r as Record<string, unknown>));
    return chain;
  };
  for (const name of ["select", "order", "limit", "not", "is", "range", "like"])
    chain[name] = () => chain;
  chain.eq = (c: string, v: unknown) => keep((r) => !(c in r) || r[c] === v);
  chain.neq = (c: string, v: unknown) => keep((r) => !(c in r) || r[c] !== v);
  chain.in = (c: string, v: unknown[]) =>
    keep((r) => !(c in r) || v.includes(r[c]));
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
  sees = false;
  manages = false;
  isHrCaller = false;
  tables = {
    people: [
      person(ISHA, "Isha", { role: "team_lead", designation: "Lead" }),
      person(JAI, "Jai", { manager_id: ISHA }),
      person("a0000000-0000-4000-8000-000000000099", "Gone", {
        employment_status: "exited",
      }),
    ],
    business_units: [{ id: UNIT, name: "Agency" }],
    departments: [{ id: DEPT, name: "Social media" }],
  };
  db.from.mockImplementation(chainFor);
  db.rpc.mockImplementation(async (name: string) => {
    if (name === "can_see_person") return { data: sees, error: null };
    if (name === "can_manage_person") return { data: manages, error: null };
    if (name === "person_private")
      return isHrCaller
        ? {
            data: [
              {
                personal_email: null,
                personal_phone: PHONE,
                date_of_birth: null,
                emergency_contact: null,
                documents_complete: false,
                documents_due_on: "2027-01-06",
                version: "v1",
              },
            ],
            error: null,
          }
        : { data: null, error: { code: "42501", message: "refused" } };
    return { data: [], error: null };
  });
});
afterEach(cleanup);

/** Server components in the tree are async: resolve them, then render. */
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
async function open(page: Promise<ReactNode>) {
  return render(<>{await resolve(await page)}</>);
}
const people = (params: Record<string, string> = {}) =>
  open(PeoplePage({ searchParams: Promise.resolve(params) }));
const profile = (id: string, tab?: string) =>
  open(
    PersonPage({
      params: Promise.resolve({ id }),
      searchParams: Promise.resolve(tab ? { tab } : {}),
    } as ComponentProps<typeof PersonPage>),
  );
function as(role: AppRole, id?: string) {
  const me = meFor(role, "social_media");
  if (id) me.person.id = id;
  isHrCaller = role === "hr";
  requireMe.mockResolvedValue(me);
}

describe("/people", () => {
  it.each(APP_ROLES)("%s reads the directory", async (role) => {
    as(role);
    const { container } = await people();
    const table = screen.getByRole("table", { name: "People directory" });
    expect(within(table).getByRole("link", { name: "Jai T." })).toHaveAttribute(
      "href",
      `/people/${JAI}`,
    );
    expect(screen.queryByText("Gone T.")).toBeNull();
    expect(
      container.querySelector("[data-page-remarks=people]"),
    ).not.toBeNull();
    // Remarks on a person are HR's; the joiners are for HR and the top two.
    expect(container.querySelectorAll("[data-badge]").length > 0).toBe(
      role === "hr",
    );
    expect(screen.queryByRole("link", { name: "Joiners" }) !== null).toBe(
      ["hr", "founder", "business_head"].includes(role),
    );
    expect(screen.queryByRole("link", { name: "New joiner" }) !== null).toBe(
      ["hr", "founder", "business_head"].includes(role),
    );
    expect(db.rpc).not.toHaveBeenCalledWith(
      "person_private",
      expect.anything(),
    );
  });

  it("does not wait for the number of joiners, which comes into its tab", async () => {
    as("hr");
    const page = await PeoplePage({ searchParams: Promise.resolve({}) });
    const { prelude } = await prerender(page);
    const html = await new Response(prelude).text();
    // A boundary of its own, so that the page can stand before it.
    expect(html).toContain("<!--$-->Joiners · 0<!--/$-->");
  });

  it("filters from the address, and only HR and the top list who left", async () => {
    as("employee");
    await people({ q: "isha", status: "exited" });
    expect(screen.getByText("1 person")).toBeVisible();
    expect(screen.getByRole("link", { name: "Isha T." })).toBeVisible();
    cleanup();
    as("hr");
    await people({ status: "exited" });
    expect(screen.getByRole("link", { name: "Gone T." })).toBeVisible();
  });

  it("the Get started steps open the exact view: my team, and the leads of my unit", async () => {
    const other = "c0000000-0000-4000-8000-000000000009";
    tables.departments.push({ id: other, name: "SEO" });
    tables.people.push(
      person("a0000000-0000-4000-8000-000000000020", "Uma", {
        department_id: other,
        role: "team_lead",
      }),
      person("a0000000-0000-4000-8000-000000000021", "Tej", {
        unit_id: "b0000000-0000-4000-8000-000000000009",
        role: "team_lead",
      }),
    );
    const names = () =>
      screen
        .getAllByRole("link", { name: / T[.]$/ })
        .map((link) => link.textContent);
    as("team_lead");
    await people({ view: "my-team" });
    expect(new Set(names())).toEqual(new Set(["Isha T.", "Jai T.", "Tej T."]));
    expect(screen.getByLabelText("Department")).toHaveValue(DEPT);
    expect(screen.getByRole("status")).toHaveTextContent(
      "3 people in social_media",
    );
    cleanup();
    as("digital_marketing_head");
    await people({ unit: "agency" });
    expect(new Set(names())).toEqual(new Set(["Isha T.", "Uma T."]));
    expect(screen.getByLabelText("Role")).toHaveValue("team_lead");
    cleanup();
    // Another unit than the person's own changes nothing.
    await people({ unit: "studio" });
    expect(new Set(names()).size).toBe(4);
  });

  it.each(APP_ROLES)("%s: who is on notice or on leave (S-4)", async (role) => {
    as(role);
    const sees3 = ["hr", "founder", "business_head"].includes(role);
    tables.people = [
      person(JAI, "Jai", { employment_status: "notice" }),
      person(ISHA, "Isha", { employment_status: "on_leave" }),
    ];
    const { container } = await people();
    const text = container.querySelector("table")?.textContent ?? "";
    expect(/notice|on leave/i.test(text)).toBe(sees3);
    const status = screen.getByLabelText("Status");
    expect(/notice|on leave/i.test(status.textContent ?? "")).toBe(sees3);
    cleanup();
    // Asked for by hand in the address: no way to tell them apart either.
    await people({ status: "notice" });
    expect(
      screen.getByText(sees3 ? "1 person" : "2 people"),
    ).toBeInTheDocument();
  });

  it("?joiner opens the panel over the Joiners tab, as before", async () => {
    as("hr");
    const { container } = await people({ joiner: "new" });
    expect(container.querySelector("[data-panel]")).toHaveAttribute(
      "data-panel",
      "/people?tab=joiners",
    );
    cleanup();
    as("employee");
    const other = await people({ joiner: "new" });
    expect(other.container.querySelector("[data-panel]")).toBeNull();
  });

  it.each([
    ["setup_request", "[data-setup-request]"],
    ["joiner_approval", "[data-approval]"],
  ])("?%s opens its window for an approver", async (param, selector) => {
    as("account_manager");
    const { container } = await people({ [param]: JAI });
    expect(container.querySelector(selector)).not.toBeNull();
  });

  it.each(APP_ROLES)(
    "%s: headcount of every unit, not of what was searched, and no score",
    async (role) => {
      as(role);
      tables.business_units.push({ id: "u2", name: "Studio" });
      const { container } = await people({ q: "isha" });
      const lines = [...container.querySelectorAll("[data-headcount]")].map(
        (li) => li.textContent,
      );
      // Who left does not count; a unit without people is a real 0.
      expect(lines).toEqual(["Agency2", "Studio0"]);
      expect(container.textContent).not.toMatch(/score/i);
    },
  );

  it.each(APP_ROLES)(
    "%s: whether the joining papers are in is for HR only",
    async (role) => {
      as(role);
      tables.employee_onboarding_items = [
        {
          id: "i1",
          person_id: JAI,
          item: "Joining documents received",
          done_at: null,
        },
      ];
      const { container } = await people();
      const marks = [...container.querySelectorAll("[data-record]")].map((td) =>
        td.getAttribute("data-record"),
      );
      expect(marks).toEqual(role === "hr" ? ["unknown", "false"] : []);
      expect(
        db.from.mock.calls.some(([t]) => t === "employee_onboarding_items"),
      ).toBe(role === "hr");
      expect(db.rpc).not.toHaveBeenCalledWith(
        "person_private",
        expect.anything(),
      );
    },
  );

  it("leave that waits stands beside the list only for who decides it", async () => {
    const one = {
      id: "l1",
      person_id: JAI,
      from_date: "2027-01-04",
      to_date: "2027-01-04",
      kind: "sick",
      reason: "Fever",
      status: "pending",
      decided_by: null,
      decided_at: null,
      created_at: "2027-01-02T05:00:00Z",
      updated_at: "2027-01-02T05:00:00Z",
    };
    tables.leave_requests_public = [one];
    const facts = (can_decide: boolean) =>
      db.rpc.mockResolvedValue({
        data: [{ id: "l1", working_days: 1, can_decide }],
        error: null,
      });
    const block = () =>
      screen.queryByRole("heading", { name: "Leave requests" }) !== null;
    facts(true);
    as("team_lead", ISHA);
    await people();
    expect(
      screen.getByRole("button", { name: /^Approve, Jai T\./ }),
    ).toBeVisible();
    // The version the row was read with goes along with the decision.
    expect(
      document.querySelector(
        'input[name="seen"][value="2027-01-02T05:00:00Z"]',
      ),
    ).not.toBeNull();
    cleanup();
    facts(false);
    await people();
    expect(block()).toBe(false);
    cleanup();
    as("hr");
    await people();
    expect(block()).toBe(true);
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    cleanup();
    tables.leave_requests_public = [];
    as("employee");
    await people();
    expect(block()).toBe(false);
  });

  it("the headings of a table cannot widen the page (375 px)", async () => {
    as("hr");
    const { container } = await people();
    expect(container.querySelector("table")?.parentElement).toHaveClass(
      "relative",
      "overflow-x-auto",
    );
  });
});

describe("leave, HR requests and policies", () => {
  const LEAVE: Partial<Record<keyof LeaveRow, unknown>> & {
    person_id: string;
    decided_by: null;
  } = {
    id: "l1",
    person_id: JAI,
    from_date: "2027-01-04",
    to_date: "2027-01-05",
    kind: "sick",
    reason: "Fever",
    status: "pending",
    decided_by: null,
    decided_at: null,
    created_at: "2027-01-02T05:00:00Z",
    updated_at: "2027-01-02T05:00:00Z",
  };

  it("a manager decides what the database says they may", async () => {
    as("team_lead", ISHA);
    tables.leave_requests_public = [LEAVE];
    db.rpc.mockResolvedValue({
      data: [{ id: "l1", working_days: 2, can_decide: true }],
      error: null,
    });
    await people({ tab: "leave" });
    expect(screen.getByText(/2 working days/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: /^Approve, Jai T\./ }),
    ).toBeVisible();
  });

  it("nobody gets Approve on their own request, only Withdraw", async () => {
    as("team_lead", JAI);
    tables.leave_requests_public = [LEAVE];
    db.rpc.mockResolvedValue({
      data: [
        {
          id: "l1",
          working_days: 2,
          can_decide: true,
          decides: "The Business Head or HR",
        },
      ],
      error: null,
    });
    await people({ tab: "leave" });
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    // Q-19: the person who asked reads who decides.
    expect(screen.getByText("The Business Head or HR decides.")).toBeVisible();
    expect(screen.getByRole("button", { name: /^Withdraw/ })).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Waiting for a decision" }),
    ).toBeNull();
  });

  it("a manager who may not decide is told who does (Q-8)", async () => {
    as("team_lead", ISHA);
    tables.leave_requests_public = [LEAVE];
    db.rpc.mockResolvedValue({
      data: [
        {
          id: "l1",
          working_days: 2,
          can_decide: false,
          decides: "The Business Head or HR",
        },
      ],
      error: null,
    });
    await people({ tab: "leave" });
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(screen.getByText("The Business Head or HR decides.")).toBeVisible();
    cleanup();
    // Not known: no name is made up.
    db.rpc.mockResolvedValue({
      data: [{ id: "l1", working_days: 2, can_decide: false }],
      error: null,
    });
    await people({ tab: "leave" });
    expect(screen.getByText("Somebody else decides this one.")).toBeVisible();
  });

  it("leave that has started: the person asks HR, HR cancels it (Q-5)", async () => {
    tables.leave_requests_public = [
      {
        ...LEAVE,
        status: "approved",
        from_date: "2020-01-01",
        to_date: "2099-01-01",
      },
    ];
    db.rpc.mockResolvedValue({ data: [], error: null });
    as("employee", JAI);
    await people({ tab: "leave" });
    expect(screen.queryByRole("button", { name: /^Cancel leave/ })).toBeNull();
    expect(screen.getByText(/This leave has started/)).toBeVisible();
    cleanup();
    as("hr");
    await people({ tab: "leave" });
    expect(
      screen.getByRole("button", { name: /^Cancel leave, Jai T\./ }),
    ).toBeVisible();
  });

  it("when HRMS has taken over, the forms are gone and the lists stay (Q-09)", async () => {
    as("employee", JAI);
    tables.settings = [{ value: { leave: false, hr_requests: false } }];
    await people({ tab: "leave" });
    expect(screen.queryByRole("form", { name: "Ask for leave" })).toBeNull();
    expect(screen.getByText(/handled in HRMS now/)).toBeVisible();
    expect(screen.getByRole("heading", { name: "My leave" })).toBeVisible();
    cleanup();
    await people({ tab: "hr-requests" });
    expect(screen.queryByRole("form", { name: "Ask HR" })).toBeNull();
  });

  const REQUEST = {
    id: "h1",
    person_id: JAI,
    summary: "A salary letter",
    status: "open",
    due_at: "2020-01-02T05:00:00Z",
    resolved_at: null,
    created_at: "2020-01-01T05:00:00Z",
    updated_at: "2020-01-01T05:00:00Z",
  };
  it("HR answers a request and sees it is overdue; the Business Head and the Founder answer it too (P2-T11)", async () => {
    as("hr");
    tables.hr_requests_public = [REQUEST];
    await people({ tab: "hr-requests" });
    expect(screen.getByText("Overdue")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Mark answered, request of Jai T." }),
    ).toBeVisible();
    cleanup();
    for (const role of ["business_head", "founder"] as const) {
      as(role);
      await people({ tab: "hr-requests" });
      expect(
        screen.getByRole("button", {
          name: "Mark answered, request of Jai T.",
        }),
      ).toBeVisible();
      cleanup();
    }
    as("team_lead", ISHA);
    await people({ tab: "hr-requests" });
    expect(
      screen.queryByRole("heading", { name: "Requests to HR" }),
    ).toBeNull();
  });

  it("without another HR person the page says who answers, and the form stays open; one's own requests are told apart (Q-8)", async () => {
    as("hr");
    await people({ tab: "hr-requests" });
    expect(screen.getByRole("form", { name: "Ask HR" })).toBeVisible();
    expect(
      screen.getByText(
        "You are the only HR person here, so the Business Head or the Founder answers.",
      ),
    ).toBeVisible();
    cleanup();
    tables.people = tables.people.filter(
      (p) => (p as { role?: string }).role !== "hr",
    );
    for (const [role, other] of [
      ["business_head", "the Founder"],
      ["founder", "the Business Head"],
      ["employee", "the Business Head or the Founder"],
    ] as const) {
      as(role);
      await people({ tab: "hr-requests" });
      expect(screen.getByRole("form", { name: "Ask HR" })).toBeVisible();
      expect(
        screen.getByText(`There is no HR person here, so ${other} answers.`),
      ).toBeVisible();
      cleanup();
    }
    tables.people.push(person("p-hr", "Hema", { role: "hr" }));
    tables.hr_requests_public = [
      REQUEST,
      { ...REQUEST, id: "h2", summary: "A new laptop bag" },
    ];
    as("employee", JAI);
    await people({ tab: "hr-requests" });
    expect(screen.getByRole("form", { name: "Ask HR" })).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("button", { name: /^Withdraw/ })
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual([
      "Withdraw, your request: A salary letter",
      "Withdraw, your request: A new laptop bag",
    ]);
  });

  it("offers a request about the Business Head to everyone but the two, says first who reads it, and not without a Founder", async () => {
    const answers = (founder: unknown) =>
      db.rpc.mockImplementation(async (name: string) => ({
        data: name === "founder_can_answer" ? founder : [],
        error: null,
      }));
    answers(true);
    for (const role of ["employee", "hr", "portal_admin"] as const) {
      as(role);
      await people({ tab: "hr-requests" });
      const ask = within(screen.getByRole("form", { name: "Ask HR" }));
      const alone = ask.getByRole("radio", {
        name: "This is about the Business Head. Only the Founder will read it.",
      });
      expect(alone).not.toBeChecked();
      expect(
        alone.compareDocumentPosition(ask.getByLabelText("What do you need?")) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(ask.getByRole("button", { name: "Send to HR" })).toBeVisible();
      fireEvent.click(alone);
      expect(ask.getByText(/^Only the Founder reads this\./)).toBeVisible();
      expect(
        ask.getByRole("button", { name: "Send to the Founder" }),
      ).toBeVisible();
      cleanup();
    }
    for (const role of ["business_head", "founder"] as const) {
      as(role);
      await people({ tab: "hr-requests" });
      expect(screen.queryAllByRole("radio")).toEqual([]);
      cleanup();
    }
    answers(false);
    as("employee");
    await people({ tab: "hr-requests" });
    expect(
      screen.getByRole("radio", { name: /^This is about the Business Head/ }),
    ).toBeDisabled();
    expect(screen.getByText(/no Founder can sign in/)).toBeVisible();
  });

  it("the Founder gives one that only they read to HR, after a warning; who wrote it sees who reads it", async () => {
    tables.hr_requests_public = [
      { ...REQUEST, founder_only: true },
      { ...REQUEST, id: "h2", summary: "A bag", founder_only: false },
    ];
    as("founder");
    await people({ tab: "hr-requests" });
    expect(document.querySelectorAll("[data-founder-only]")).toHaveLength(1);
    const give = within(
      screen.getByRole("form", { name: "Give it to HR, request of Jai T." }),
    );
    expect(give.getByText(/This cannot be taken back/)).toBeInTheDocument();
    expect(give.getByRole("checkbox")).toBeRequired();
    cleanup();
    as("employee", JAI);
    await people({ tab: "hr-requests" });
    expect(
      screen.getByText("Only you and the Founder read this."),
    ).toBeVisible();
    expect(screen.queryByRole("form", { name: /^Give it to HR/ })).toBeNull();
  });

  it("policies: a person acknowledges their own; HR sees who has not yet", async () => {
    const policy = {
      id: "k1",
      person_id: JAI,
      policy: "Leave policy",
      assigned_on: "2027-01-01",
      acknowledged_at: null,
    };
    tables.policy_acknowledgements = [policy];
    as("employee", JAI);
    await people({ tab: "policies" });
    expect(
      screen.getByRole("button", { name: "I have read it: Leave policy" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Assign a policy" }),
    ).toBeNull();
    cleanup();
    as("hr");
    await people({ tab: "policies" });
    expect(screen.getByText("0 of 1 acknowledged")).toBeVisible();
    expect(screen.getByText(/^1 not yet/)).toBeVisible();
    expect(
      screen.getByRole("form", { name: "Assign a policy" }),
    ).toBeInTheDocument();
  });
});

describe("/people/[id]", () => {
  it.each(APP_ROLES)("%s: private details for HR only", async (role) => {
    as(role);
    sees = ["hr", "founder", "business_head", "team_lead"].includes(role);
    const { container } = await profile(JAI, "private");
    const hr = role === "hr";
    expect(
      screen.queryByRole("link", { name: "Private details" }) !== null,
    ).toBe(hr);
    expect(
      screen.queryByRole("form", { name: "Private details" }) !== null,
    ).toBe(hr);
    expect(container.innerHTML.includes(PHONE)).toBe(hr);
    if (!hr) {
      expect(
        db.rpc.mock.calls.some(([name]) => name === "person_private"),
      ).toBe(false);
      expect(
        db.from.mock.calls.some(([name]) => /people_private/.test(name)),
      ).toBe(false);
    }
  });

  it("a colleague reads About and Work, not Joining, Leave or the record", async () => {
    as("employee");
    await profile(JAI);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Jai T.",
    );
    const tabs = screen.getByRole("navigation", { name: "Profile tabs" });
    expect(
      within(tabs)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["About", "Work"]);
    expect(screen.queryByText("Employee code")).toBeNull();
    expect(screen.queryByRole("form", { name: "Edit the record" })).toBeNull();
    // A missing phone and location are said, not left empty (G-10).
    expect(screen.getAllByText("Not recorded")).toHaveLength(2);
  });

  it("HR edits an employee, not the Founder and not someone who left", async () => {
    as("hr");
    sees = true;
    await profile(JAI);
    expect(
      screen.getByRole("form", { name: "Edit the record" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Manager")).toHaveValue(ISHA);
    cleanup();
    tables.people = [person(JAI, "Jai", { role: "founder" })];
    await profile(JAI);
    expect(screen.queryByRole("form", { name: "Edit the record" })).toBeNull();
    cleanup();
    tables.people = [person(JAI, "Jai", { employment_status: "exited" })];
    await profile(JAI);
    expect(screen.queryByRole("form", { name: "Edit the record" })).toBeNull();
    expect(screen.getByText(/has left/)).toBeVisible();
  });

  it("a missing capacity is said, and only the person's Team Lead plans it", async () => {
    as("team_lead", ISHA);
    sees = true;
    manages = true;
    await profile(JAI, "work");
    expect(
      screen.getByRole("form", { name: "Set the capacity" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Not recorded")).toBeVisible();
    expect(screen.getByText("No open task that you can see.")).toBeVisible();
    cleanup();
    manages = false;
    await profile(JAI, "work");
    expect(screen.queryByRole("form", { name: "Set the capacity" })).toBeNull();
  });

  it("the joining tab: the owner of an item and the top two tick it; only HR sees the documents", async () => {
    tables.employee_onboarding_items = [
      {
        id: "i1",
        item: "Laptop ready",
        category: "it",
        owner_id: ISHA,
        person_id: JAI,
        due_on: "2027-01-04",
        done_at: null,
      },
    ];
    as("team_lead", ISHA);
    sees = true;
    await profile(JAI, "joining");
    expect(
      screen.getByRole("checkbox", { name: "Laptop ready: not done" }),
    ).toBeEnabled();
    expect(screen.queryByText(/Joining documents/)).toBeNull();
    cleanup();
    as("founder");
    await profile(JAI, "joining");
    expect(
      screen.getByRole("checkbox", { name: "Laptop ready: not done" }),
    ).toBeEnabled();
    expect(screen.queryByText(/Joining documents/)).toBeNull();
    cleanup();
    as("hr");
    await profile(JAI, "joining");
    expect(
      screen.getByText(/not all received yet, due Wed 6 Jan/),
    ).toBeVisible();
  });

  it("the owner of an item gets the Joining tab, whoever they are (Q-8)", async () => {
    as("finance", ISHA);
    await profile(JAI);
    expect(screen.queryByRole("link", { name: "Joining" })).toBeNull();
    cleanup();
    tables.employee_onboarding_items = [
      {
        id: "i1",
        item: "Card",
        category: "hr",
        owner_id: ISHA,
        person_id: JAI,
      },
    ];
    await profile(JAI);
    expect(screen.getByRole("link", { name: "Joining" })).toBeVisible();
  });

  it("nobody ticks their own documents, on the checklist or in private details (S-6)", async () => {
    tables.employee_onboarding_items = [
      {
        id: "i1",
        item: "Joining documents received",
        category: "hr",
        owner_id: JAI,
        person_id: JAI,
        due_on: null,
        done_at: null,
      },
    ];
    as("hr", JAI);
    sees = true;
    await profile(JAI, "joining");
    expect(screen.queryByRole("checkbox")).toBeNull();
    cleanup();
    await profile(JAI, "private");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText(/there is no other HR person yet/)).toBeVisible();
    cleanup();
    tables.people.push(person("p-hr", "Hema", { role: "hr" }));
    await profile(JAI, "private");
    expect(
      screen.getByText(/Another HR person ticks this for you/),
    ).toBeVisible();
    cleanup();
    as("hr");
    await profile(JAI, "joining");
    expect(screen.getByRole("checkbox")).toBeEnabled();
  });

  it.each(["hr", "founder", "business_head"] as const)(
    "%s: goes on to the handover and to the role, manager and last day (P4-T09)",
    async (role) => {
      as(role);
      sees = true;
      await profile(JAI);
      expect(
        screen.getByRole("link", { name: "Hand over their work" }),
      ).toHaveAttribute("href", `/handover?person=${JAI}`);
      expect(
        screen.getByRole("link", { name: "Role, manager and last day" }),
      ).toHaveAttribute("href", `/admin/people-roles?person=${JAI}`);
    },
  );

  it("a manager gets the handover only; everyone else, and the person, neither link (P4-T09)", async () => {
    as("team_lead", ISHA);
    sees = manages = true;
    await profile(JAI);
    expect(
      screen.getByRole("link", { name: "Hand over their work" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Role, manager and last day" }),
    ).toBeNull();
    cleanup();
    for (const [role, id] of [
      ["employee", ISHA],
      ["portal_admin", ISHA],
      ["hr", JAI],
    ] as const) {
      as(role, id);
      manages = false;
      const { container } = await profile(JAI);
      const links = [...container.querySelectorAll("a")].map((a) =>
        a.getAttribute("href"),
      );
      expect(links.join(" "), role).not.toMatch(/handover|people-roles/);
      cleanup();
    }
  });

  it("a manager sees neither notice nor the last working day (S-4)", async () => {
    tables.people = [
      person(JAI, "Jai", {
        employment_status: "notice",
        exit_on: "2027-03-31",
      }),
    ];
    as("team_lead", ISHA);
    sees = true;
    const manager = await profile(JAI);
    expect(manager.container.innerHTML).not.toMatch(/notice|31 Mar|Last work/i);
    cleanup();
    as("founder");
    await profile(JAI);
    expect(screen.getByText("Last working day")).toBeVisible();
    expect(screen.getByText(/31 Mar/)).toBeVisible();
  });

  it("someone who does not exist, or a broken address, says so", async () => {
    as("hr");
    await profile("not-an-id");
    expect(
      screen.getByRole("heading", { level: 2, name: "No such person" }),
    ).toBeVisible();
  });
});
