import { cleanup, render, screen, within } from "@testing-library/react";
import {
  type ComponentProps,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import RequisitionPage from "./[id]/page";
import { HIRING_ROLES, raisesRequisitions } from "./_lib/model";
import CandidatePage from "./candidates/[id]/page";
import NewRequisitionPage from "./new/page";
import HiringPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  redirect: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => (
    <span data-page-remarks={pageKey} />
  ),
}));

const REQ = "40700000-0000-4000-8000-000000000001";
const CAND = "40700000-0000-4000-8000-000000000010";
const DEPT = "c0000000-0000-4000-8000-000000000001";
const ME = meFor("talent").person.id;
const LEAD = "a0000000-0000-4000-8000-000000000009";
const EMAIL = "asha.t407@example.test";
const who = (id: string, name: string) => ({
  id,
  full_name: `${name} Test`,
  display_name: `${name} T.`,
});

const requisition = (over: object = {}) => ({
  id: REQ,
  role_title: "Video editor",
  skills: "Premiere",
  urgency: "high",
  reason: "Load",
  status: "open",
  requested_by: LEAD,
  created_by: LEAD,
  approved_at: "2027-01-02T06:00:00Z",
  first_shortlist_on: null,
  decision_note: null,
  closed_at: null,
  created_at: "2027-01-01T06:00:00Z",
  updated_at: "2027-01-02T06:00:00.123456+00:00",
  department: { id: DEPT, name: "Social media" },
  requester: who(LEAD, "Isha"),
  approver: who("x", "Bharat"),
  candidates: [{ stage: "sourced" }, { stage: "rejected" }],
  ...over,
});
const candidate = (over: object = {}) => ({
  id: CAND,
  name: "Asha T407",
  source: "Referral",
  stage: "submitted",
  stage_at: "2027-01-03T06:00:00Z",
  joining_on: null,
  cleared_at: null,
  owner: who(ME, "Lokesh"),
  requisition: { id: REQ, role_title: "Video editor", status: "open" },
  consent_on: "2027-01-01",
  offer_issued_on: null,
  offer_accepted: null,
  created_at: "2027-01-01T06:00:00Z",
  ...over,
});
const interview = (over: object = {}) => ({
  interview_id: "40700000-0000-4000-8000-000000000020",
  candidate_id: CAND,
  candidate_name: "Asha T407",
  requisition_id: REQ,
  role_title: "Video editor",
  wanted_by: "2027-01-08",
  asked_at: "2027-01-03T06:00:00Z",
  meeting_id: "40700000-0000-4000-8000-000000000030",
  starts_at: "2026-01-04T05:30:00Z",
  ends_at: "2026-01-04T06:00:00Z",
  location: null,
  status: "scheduled",
  organizer_id: LEAD,
  organizer_name: "Isha T.",
  can_open: true,
  panel: [],
  ...over,
});

let tables: Record<string, unknown[] | null>;
let rpcs: Record<string, unknown>;
beforeEach(() => {
  tables = {
    requisitions: [requisition()],
    requisition_events: [
      {
        id: "e1",
        kind: "raised",
        at: "2027-01-01T06:00:00Z",
        to_status: "draft",
        details: null,
        person: who(LEAD, "Isha"),
      },
    ],
    candidates: [candidate()],
    candidates_public: [{ email: EMAIL }],
    departments: [
      { id: DEPT, name: "Social media" },
      { id: "d2", name: "SEO" },
    ],
    people: [who(ME, "Lokesh")],
  };
  rpcs = {
    candidate_moves: ["interview", "rejected"],
    candidate_history: [],
    hiring_interviews: [],
    hiring_interviewers: [{ id: LEAD, name: "Isha T." }],
    capacity_gaps: [],
    can_edit_requisition: true,
  };
  db.from.mockReset().mockImplementation((table: string) => {
    const rows = tables[table];
    const answer = rows
      ? { data: rows, error: null }
      : { data: null, error: { code: "XX000" } };
    const chain: Record<string, unknown> = {
      then: (done: (r: unknown) => unknown) => done(answer),
      maybeSingle: async () =>
        rows ? { data: rows[0] ?? null, error: null } : answer,
    };
    for (const name of ["select", "eq", "neq", "in", "not", "order", "limit"])
      chain[name] = () => chain;
    return chain;
  });
  db.rpc
    .mockReset()
    .mockImplementation(async (name: string) =>
      name in rpcs
        ? { data: rpcs[name], error: null }
        : { data: null, error: { code: "XX000" } },
    );
});
afterEach(cleanup);

/** Renders a server tree: async components are awaited first. */
async function settle(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(settle));
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<{ children?: ReactNode }>;
  if (
    typeof el.type === "function" &&
    el.type.constructor.name === "AsyncFunction"
  )
    return settle(
      await (el.type as (p: object) => Promise<ReactNode>)(el.props),
    );
  if (el.props.children === undefined) return el;
  const children = await settle(el.props.children);
  return { ...el, props: { ...el.props, children } } as ReactElement;
}
async function show(page: Promise<ReactNode>) {
  return render(<>{await settle(await page)}</>);
}
const as = (role: AppRole) => requireMe.mockResolvedValue(meFor(role));
const hiring = (params: Record<string, string> = {}) =>
  HiringPage({ searchParams: Promise.resolve(params) } as ComponentProps<
    typeof HiringPage
  >);
const requisitionPage = () =>
  RequisitionPage({ params: Promise.resolve({ id: REQ }) });
const candidatePage = () =>
  CandidatePage({ params: Promise.resolve({ id: CAND }) });

describe("who opens what", () => {
  it.each(APP_ROLES)(
    "%s: the hiring pages, or a refusal that asks the database nothing",
    async (role) => {
      const may = HIRING_ROLES.includes(role);
      as(role);
      for (const page of [
        () => hiring(),
        () => hiring({ tab: "candidates" }),
        () => hiring({ tab: "interviews" }),
        requisitionPage,
        candidatePage,
      ]) {
        const { container, unmount } = await show(page());
        expect(
          screen.queryByText("Hiring is not shared with you") === null,
        ).toBe(may);
        if (!may) expect(container.textContent).not.toMatch(/Asha|Video/);
        unmount();
      }
      if (!may) {
        expect(db.from).not.toHaveBeenCalled();
        expect(db.rpc).not.toHaveBeenCalled();
      }
      const { unmount } = await show(
        NewRequisitionPage({ searchParams: Promise.resolve({}) }),
      );
      expect(
        screen.queryByRole("form", { name: "Raise a requisition" }) !== null,
      ).toBe(raisesRequisitions(role));
      unmount();
    },
  );
});

describe("requisitions", () => {
  it("counts the people at each step, and lists them below with their next step", async () => {
    tables.requisitions = [
      requisition({
        department: { id: DEPT, name: "Social media", lead: who("x", "Omar") },
        candidates: [
          "sourced",
          "screened",
          "screened",
          "submitted",
          "accepted",
          "joined",
          "rejected",
        ].map((stage) => ({ stage })),
      }),
    ];
    tables.candidates = [
      candidate({ id: "c1", name: "Asha T407", stage: "sourced" }),
      candidate({ id: "c2", name: "Ravi T407", stage: "submitted" }),
      candidate({
        id: "c3",
        name: "Done T407",
        stage: "joined",
        requisition: { id: "r2", role_title: "Old", status: "filled" },
      }),
    ];
    as("talent");
    const { container } = await show(hiring());
    const row = container.querySelector(`[data-requisition="${REQ}"]`);
    expect(
      [...(row?.querySelectorAll("[data-num]") ?? [])].map((td) => [
        td.getAttribute("data-l"),
        td.textContent,
      ]),
    ).toEqual([
      ["Sourced", "3"],
      ["Shortlisted", "1"],
      ["Interview", "0"],
      ["Offer", "1"],
      ["Joined", "1"],
    ]);
    expect(row).toHaveTextContent("Omar T.");
    expect(row).toHaveTextContent("raised by Isha T.");
    const table = within(
      screen.getByRole("table", { name: "Candidates and their stage" }),
    );
    // A step that asks for nothing is done here, from the stage that is shown.
    const move = table.getByRole("button", {
      name: "Move to Screened, Asha T407",
    });
    expect(move.closest("form")).toHaveFormValues({
      id: "c1",
      version: "sourced",
    });
    // A step with a day is done on the candidate's page.
    expect(
      table.getByRole("link", { name: "Move to Interview, Ravi T407" }),
    ).toHaveAttribute("href", "/hiring/candidates/c2#candidate-next");
    // Joined on a closed requisition: done, so not listed here.
    expect(table.queryByText("Done T407")).toBeNull();
    expect(container.innerHTML).not.toContain(EMAIL);
    cleanup();
    as("hr");
    await show(hiring());
    expect(screen.queryByRole("button", { name: /^Move to/ })).toBeNull();
  });
  it("lists them, counting only who is in process", async () => {
    as("talent");
    await show(hiring());
    const row = within(
      screen.getByRole("table", { name: "Requisitions by step" }),
    );
    expect(row.getByRole("link", { name: "Video editor" })).toHaveAttribute(
      "href",
      `/hiring/${REQ}`,
    );
    expect(row.getByRole("cell", { name: "1" })).toBeInTheDocument();
  });
  it("says so when a read fails, and never shows it as empty", async () => {
    as("talent");
    tables.requisitions = null;
    await show(hiring());
    expect(
      screen.getByText(/requisitions could not be loaded/),
    ).toBeInTheDocument();
    expect(screen.queryByText("No requisition is running")).toBeNull();
  });
  it("a draft that the Business Head changed says so, beside who raised it, and in the history", async () => {
    tables.requisitions = [requisition({ status: "draft", approved_at: null })];
    tables.requisition_events = [
      {
        id: "e2",
        kind: "changed",
        at: "2027-01-02T06:00:00Z",
        to_status: null,
        details: "Role: Intern to Video editor",
        person: who(ME, "Bharat"),
      },
      ...(tables.requisition_events ?? []),
    ];
    as("business_head");
    const { container } = await show(requisitionPage());
    expect(container.querySelector("header")?.textContent).toMatch(
      /raised by Isha T\. on .* last changed by Bharat T\. on/,
    );
    expect(
      screen.getByText(/The Founder is told when you approve it/),
    ).toHaveTextContent("You changed what is asked for yourself.");
    expect(
      screen.getByRole("button", { name: "Approve, Video editor" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Role: Intern to Video editor")).toBeVisible();
    expect(
      [...container.querySelectorAll("[data-event]")].map((e) =>
        e.getAttribute("data-event"),
      ),
    ).toEqual(["changed", "raised"]);
  });
  it("a draft: the Business Head decides it, their own too; Talent waits", async () => {
    tables.requisitions = [
      requisition({ status: "draft", approved_at: null, approver: null }),
    ];
    as("business_head");
    const first = await show(requisitionPage());
    expect(
      screen.getByRole("button", { name: "Approve, Video editor" }),
    ).toBeInTheDocument();
    first.unmount();
    tables.requisitions = [
      requisition({ status: "draft", requested_by: ME, approved_at: null }),
    ];
    const own = await show(requisitionPage());
    expect(
      screen.getByRole("button", { name: "Approve, Video editor" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Withdraw, Video editor" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/The Founder is told when you approve it/),
    ).toHaveTextContent("You raised it yourself.");
    own.unmount();
    tables.requisitions = [requisition({ status: "draft", approved_at: null })];
    as("talent");
    await show(requisitionPage());
    expect(
      screen.getByText("Waiting for the Founder or the Business Head."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Add a candidate" })).toBeNull();
  });
  it("HR reads an open one and changes nothing; the Founder runs it as the Business Head does", async () => {
    as("hr");
    const hr = await show(requisitionPage());
    expect(hr.container.querySelectorAll("form")).toHaveLength(0);
    hr.unmount();
    const forms = [];
    for (const role of ["business_head", "founder"] as const) {
      as(role);
      const { container, unmount } = await show(requisitionPage());
      expect(
        screen.getByRole("form", { name: "Add a candidate" }),
      ).toBeInTheDocument();
      forms.push(container.querySelectorAll("form").length);
      unmount();
    }
    expect(forms[0]).toBeGreaterThan(1);
    expect(forms[1]).toBe(forms[0]);
  });
  it("fills the form in from the capacity alert, without who", async () => {
    rpcs.capacity_gaps = [
      {
        department_id: DEPT,
        department_name: "Social media",
        people: 2,
        since: "2027-01-01T06:00:00Z",
        detail: "Open work has been above 120%.",
        role_title: "Editor",
        waiting: 1,
      },
    ];
    as("team_lead");
    const list = await show(hiring());
    expect(
      screen.getByRole("link", {
        name: "Raise a requisition for Social media",
      }),
    ).toHaveAttribute("href", `/hiring/new?capacity=${DEPT}`);
    expect(screen.getByText(/1 requisition is already running/)).toBeVisible();
    list.unmount();
    await show(
      NewRequisitionPage({ searchParams: Promise.resolve({ capacity: DEPT }) }),
    );
    expect(screen.getByLabelText("Department")).toHaveValue(DEPT);
    expect(screen.getByLabelText("Role")).toHaveValue("Editor");
    expect(screen.getByLabelText("Urgency")).toHaveValue("high");
    expect(screen.getByLabelText("Why this hire is needed")).toHaveValue(
      "Capacity alert for 2 people in Social media: Open work has been above 120%.",
    );
  });
});

describe("a candidate", () => {
  it("the email: Talent, HR, the Founder and the Business Head; the Team Lead is never sent it", async () => {
    for (const role of HIRING_ROLES) {
      db.from.mockClear();
      as(role);
      const { container, unmount } = await show(candidatePage());
      const reads = role !== "team_lead";
      expect(container.innerHTML.includes(EMAIL), role).toBe(reads);
      expect(
        db.from.mock.calls.some(([t]) => t === "candidates_public"),
        role,
      ).toBe(reads);
      unmount();
    }
  });
  it("the details are edited by Talent, the Business Head and the Founder only", async () => {
    for (const role of HIRING_ROLES) {
      as(role);
      const { unmount } = await show(candidatePage());
      expect(screen.queryByText("Edit the details") !== null, role).toBe(
        ["talent", "business_head", "founder"].includes(role),
      );
      unmount();
    }
  });
  it("the steps come from the database, and none are made up", async () => {
    as("team_lead");
    const first = await show(candidatePage());
    expect(
      [...screen.getByLabelText("Move to").querySelectorAll("option")].map(
        (o) => o.value,
      ),
    ).toEqual(["", "interview", "rejected"]);
    first.unmount();
    rpcs.candidate_moves = [];
    as("hr");
    await show(candidatePage());
    expect(
      screen.getByText("The next step is someone else's."),
    ).toBeInTheDocument();
  });
  it("feedback: an interviewer sends their own before reading the others'", async () => {
    tables.candidates = [candidate({ stage: "interview" })];
    const mine = {
      person_id: ME,
      name: "Lokesh T.",
      sent_at: null,
      recommendation: null,
      notes: null,
    };
    const other = {
      person_id: LEAD,
      name: "Isha T.",
      sent_at: "2026-01-04T06:10:00Z",
      recommendation: null,
      notes: null,
    };
    rpcs.hiring_interviews = [interview({ panel: [other, mine] })];
    as("talent");
    const first = await show(candidatePage());
    expect(
      screen.getByRole("form", { name: "Your feedback" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/You read it after sending yours/),
    ).toBeInTheDocument();
    first.unmount();
    rpcs.hiring_interviews = [
      interview({
        panel: [
          { ...other, recommendation: "yes", notes: "Good reel" },
          { ...mine, sent_at: "2026-01-04T06:20:00Z", recommendation: "no" },
        ],
      }),
    ];
    await show(candidatePage());
    expect(screen.queryByRole("form", { name: "Your feedback" })).toBeNull();
    expect(screen.getByText("Good reel")).toBeInTheDocument();
  });
  it("a booked interview: whoever may book calls it off, whoever booked it, and is reminded to tell the candidate", async () => {
    tables.candidates = [candidate({ stage: "interview" })];
    rpcs.hiring_interviews = [
      interview({ starts_at: "2099-01-04T05:30:00Z", version: "v7" }),
    ];
    for (const role of HIRING_ROLES) {
      as(role);
      const { container, unmount } = await show(candidatePage());
      const books = raisesRequisitions(role);
      const button = screen.queryByRole("button", { name: /^Call it off, / });
      expect(button !== null, role).toBe(books);
      expect(
        screen.queryByText(/Tell the candidate yourself/) !== null,
        role,
      ).toBe(books);
      if (books)
        expect(
          container.querySelector('input[name="version"][value="v7"]'),
        ).not.toBeNull();
      unmount();
    }
  });
  it("accepted: HR gets the way to the joiner sheet, without a name in the address", async () => {
    tables.candidates = [
      candidate({ stage: "accepted", offer_accepted: true }),
    ];
    as("hr");
    await show(candidatePage());
    expect(
      screen.getByRole("link", { name: "Start the joiner sheet" }),
    ).toHaveAttribute("href", "/people?joiner=new");
  });
  it("one that is gone or not shared says the same", async () => {
    tables.candidates = [];
    as("team_lead");
    await show(candidatePage());
    expect(
      screen.getByText("This candidate is not available"),
    ).toBeInTheDocument();
  });
});

it("interviews: mine by default, all on request, and what waits for my feedback", async () => {
  const panel = [
    {
      person_id: ME,
      name: "Lokesh T.",
      sent_at: null,
      recommendation: null,
      notes: null,
    },
  ];
  rpcs.hiring_interviews = [
    interview({ panel }),
    interview({
      interview_id: "other",
      candidate_name: "Ravi T407",
      status: "waiting",
      meeting_id: null,
      starts_at: null,
      organizer_id: null,
    }),
  ];
  as("talent");
  const first = await show(hiring({ tab: "interviews" }));
  expect(
    screen.getByText("1 interview waits for your feedback."),
  ).toBeVisible();
  expect(screen.queryByText("Ravi T407")).toBeNull();
  first.unmount();
  await show(hiring({ tab: "interviews", who: "all" }));
  expect(screen.getByText("Ravi T407")).toBeInTheDocument();
  expect(screen.getByText("To be booked")).toBeInTheDocument();
});

it("the board has a column for every step, with the candidate in theirs", async () => {
  as("talent");
  const { container } = await show(hiring({ tab: "candidates" }));
  expect(
    [...container.querySelectorAll("[data-stage]")].map((c) =>
      c.getAttribute("data-stage"),
    ),
  ).toEqual([
    "sourced",
    "screened",
    "shortlisted",
    "submitted",
    "interview",
    "offer",
    "accepted",
    "joined",
  ]);
  expect(
    container.querySelector('[data-stage="submitted"]')?.textContent,
  ).toContain("Asha T407");
  expect(container.innerHTML).not.toContain(EMAIL);
});
