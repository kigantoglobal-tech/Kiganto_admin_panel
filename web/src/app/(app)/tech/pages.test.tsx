import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  axeFindings,
  namesWithoutTheirText,
} from "@/app/(app)/admin/axe-testing";
import { meFor } from "@/components/layout/testing";
import type {
  Defect,
  Evaluation,
  Incident,
  Release,
  TechProjectDetail,
  TechProjectRow,
} from "./_lib/data";
import { rowVersion } from "./_lib/model";
import NewRecordPage from "./[kind]/new/page";
import RecordPage from "./[kind]/[id]/page";
import AiPage from "../ai/page";
import TechPage from "./page";
import ProjectPage from "./projects/[code]/page";
import NewProjectPage from "./projects/new/page";
import NewAnyProjectPage from "../projects/new/page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const data = vi.hoisted(() => ({
  loadTechProjects: vi.fn(),
  loadRowRights: vi.fn(),
  loadProposals: vi.fn(),
  loadProjectOptions: vi.fn(),
  loadDefects: vi.fn(),
  loadReleases: vi.fn(),
  loadIncidents: vi.fn(),
  loadEvaluations: vi.fn(),
  loadLatestEvaluations: vi.fn(),
  loadRecord: vi.fn(),
  loadTechProject: vi.fn(),
  loadRights: vi.fn(),
  loadPeople: vi.fn(),
  loadMilestones: vi.fn(),
  loadMembers: vi.fn(),
  loadFixHours: vi.fn(),
  loadNewProjectChoices: vi.fn(),
  loadNewProjectDepartments: vi.fn(),
  otherBranch: vi.fn(),
}));
vi.mock("./_lib/data", () => ({
  ...data,
  LIST_LIMIT: 200,
  NO_FILTERS: {
    unit: null,
    project: null,
    severity: null,
    state: null,
    late: false,
    metric: null,
  },
}));
const loadProjectValues = vi.hoisted(() => vi.fn());
vi.mock("@/app/(app)/projects/_lib/data", () => ({ loadProjectValues }));
const server = vi.hoisted(() => ({
  sent: [] as Record<string, string>[],
  answer: (values: Record<string, string>): object => ({ values }),
}));
vi.mock("./actions", () => {
  const action = async (_previous: object, form: FormData) => {
    const values = Object.fromEntries(form) as Record<string, string>;
    server.sent.push(values);
    return server.answer(values);
  };
  return Object.fromEntries(
    [
      "createProject",
      "saveProject",
      "moveProject",
      "askApproval",
      "decideProposal",
      "confirmDocs",
      "addMilestone",
      "moveMilestone",
      "saveMilestone",
      "addMember",
      "createDefect",
      "saveDefect",
      "moveDefect",
      "createRelease",
      "saveRelease",
      "createIncident",
      "saveIncident",
      "createEvaluation",
      "saveEvaluation",
    ].map((name) => [name, action]),
  );
});
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: (props: { label: string; anchor?: string; goTo?: string }) => (
    <button
      type="button"
      aria-label={`Remarks on ${props.label}`}
      data-anchor={props.anchor}
      data-goto={props.goTo}
    />
  ),
}));
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => (
    <button type="button">Remarks on this page: {pageKey}</button>
  ),
}));

const ID = "e2e68000-0000-4000-8000-000000000001";
const PERSON = "a0000000-0000-4000-8000-000000000004";
const NONE = {
  can_edit: false,
  can_work: false,
  can_lead: false,
  can_accept: false,
  can_decide: false,
};
const LEAD = {
  can_edit: true,
  can_work: true,
  can_lead: true,
  can_accept: true,
  can_decide: false,
};
const PROJECT: TechProjectDetail = {
  id: ID,
  code: "PRJ-0001",
  name: "Store",
  kind: "website",
  status: "proposal_drafting",
  health: null,
  health_reason: null,
  start_on: null,
  target_end_on: null,
  docs_complete: false,
  waiting_since: null,
  approved_at: null,
  brand_id: ID,
  brand: null,
  department: { name: "Tech" },
  unit: { code: "tech", name: "Kiganto Tech" },
  owner: { id: PERSON, name: "Priya F." },
  owner_id: PERSON,
  description: null,
  approver_id: null,
  approver: null,
  approved_by: null,
  proposal_version: 3,
  needs_approval: true,
};
/** The same project in the list. */
const ROW: TechProjectRow = { ...PROJECT, unit_id: "u", department_id: "d" };
const DEFECT: Defect = {
  id: ID,
  title: "Cart total is wrong",
  severity: "critical",
  status: "open",
  reported_on: "2020-01-01",
  due_on: "2020-01-02",
  resolved_on: null,
  owner_id: null,
  owner: null,
  project: {
    id: ID,
    code: "PRJ-0001",
    name: "Store",
    unit: { code: "tech" },
  },
};

beforeEach(() => {
  server.sent.length = 0;
  server.answer = (values) => ({ values });
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("team_lead", "tech"));
  for (const load of Object.values(data)) {
    load.mockReset();
    load.mockResolvedValue([]);
  }
  data.loadRights.mockResolvedValue(NONE);
  data.otherBranch.mockResolvedValue(null);
  data.loadRowRights.mockResolvedValue(new Map());
  data.loadProposals.mockResolvedValue(new Map());
  loadProjectValues.mockReset();
  loadProjectValues.mockResolvedValue(new Map());
});
afterEach(cleanup);

const list = async (params: Record<string, string> = {}) =>
  render(await TechPage({ searchParams: Promise.resolve(params) }));
const project = async (row: Partial<TechProjectDetail> = {}) => {
  data.loadTechProject.mockResolvedValue({ ...PROJECT, ...row });
  render(await ProjectPage({ params: Promise.resolve({ code: "PRJ-0001" }) }));
};
const defect = async (row: Partial<Defect> = {}) => {
  data.loadRecord.mockResolvedValue({ ...DEFECT, ...row });
  render(
    await RecordPage({ params: Promise.resolve({ kind: "defects", id: ID }) }),
  );
};
const denied = () =>
  screen.getByRole("heading", { name: "You do not have access to this" });

describe("Kiganto AI and Kiganto Tech, an entry each (28 Dec 2026)", () => {
  const LISTS = [
    ["/ai", "Kiganto AI", "ai_studio", "ai", AiPage],
    ["/tech", "Kiganto Tech", "tech", "tech", TechPage],
  ] as const;

  it.each(LISTS)(
    "%s shows only the records of %s, and its links stay there",
    async (href, name, unit, key, Page) => {
      requireMe.mockResolvedValue(meFor("operations_head"));
      render(await Page({ searchParams: Promise.resolve({}) }));
      expect(
        screen.getByRole("heading", { level: 1, name }),
      ).toBeInTheDocument();
      expect(data.loadTechProjects).toHaveBeenCalledWith(unit);
      // An empty list with no filter of the person's is not "no match".
      expect(
        screen.getByRole("heading", { name: "No projects yet" }),
      ).toBeInTheDocument();
      const lists = screen.getByRole("navigation", { name: `${name} lists` });
      expect(
        within(lists)
          .getAllByRole("link")
          .map((link) => link.getAttribute("href")),
      ).toEqual([
        href,
        ...["defects", "releases", "incidents", "evaluations"].map(
          (tab) => `${href}?tab=${tab}`,
        ),
      ]);
      expect(screen.getByRole("link", { name: "New project" })).toHaveAttribute(
        "href",
        `/tech/projects/new?branch=${key}`,
      );
      expect(
        screen.getByRole("form", { name: "Filter projects" }),
      ).toHaveAttribute("action", href);

      cleanup();
      render(await Page({ searchParams: Promise.resolve({ tab: "defects" }) }));
      expect(data.loadDefects).toHaveBeenCalledWith(
        expect.objectContaining({ unit }),
      );
      expect(data.loadProjectOptions).toHaveBeenCalledWith(unit);
      expect(screen.getByRole("link", { name: "New defect" })).toHaveAttribute(
        "href",
        `/tech/defects/new?branch=${key}`,
      );
    },
  );

  it("a project and a record of Kiganto AI lead back to Kiganto AI", async () => {
    await project({ unit: { code: "ai_studio", name: "Kiganto AI" } });
    expect(
      screen.getByRole("link", { name: "Back to Kiganto AI" }),
    ).toHaveAttribute("href", "/ai");
    expect(
      screen.getByRole("link", { name: "All defects of this project" }),
    ).toHaveAttribute("href", "/ai?tab=defects&project=PRJ-0001");
    cleanup();
    await defect({
      project: { ...DEFECT.project, unit: { code: "ai_studio" } },
    });
    expect(
      screen.getByRole("link", { name: "Back to defects" }),
    ).toHaveAttribute("href", "/ai?tab=defects");
  });

  it("a new record is chosen among the projects of the branch it was opened from", async () => {
    render(
      await NewRecordPage({
        params: Promise.resolve({ kind: "defects" }),
        searchParams: Promise.resolve({ branch: "ai" }),
      }),
    );
    expect(data.loadProjectOptions).toHaveBeenCalledWith("ai_studio");
    expect(
      screen.getByText("There is no Kiganto AI project you can open yet."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to defects" }),
    ).toHaveAttribute("href", "/ai?tab=defects");
  });
});

describe("/tech", () => {
  it.each(["hr", "talent", "finance", "portal_admin"] as const)(
    "is not for %s (docs/04 §3 Tasks and projects)",
    async (role) => {
      requireMe.mockResolvedValue(meFor(role));
      await list();
      expect(denied()).toBeInTheDocument();
      expect(data.loadTechProjects).not.toHaveBeenCalled();
    },
  );

  it("shows what is missing as missing, with a remark badge on each project", async () => {
    data.loadTechProjects.mockResolvedValue([ROW]);
    await list();
    const row = screen.getByRole("link", { name: "PRJ-0001" }).closest("tr")!;
    expect(row).toHaveTextContent("Not reviewed");
    expect(row).toHaveTextContent("Brand hidden");
    expect(row).toHaveTextContent("Documentation not confirmed");
    expect(
      within(row).getByRole("button", { name: /Remarks on PRJ-0001/ }),
    ).toHaveAttribute("data-goto", "/tech/projects/PRJ-0001");
  });

  it("reads the list and its filters from the address, and drops what it does not know", async () => {
    await list({
      tab: "defects",
      project: "PRJ-0001",
      severity: "high",
      state: "nonsense",
      late: "1",
    });
    expect(data.loadDefects).toHaveBeenCalledWith({
      unit: "tech",
      project: "PRJ-0001",
      severity: "high",
      state: null,
      late: true,
      metric: null,
    });
    expect(screen.getByLabelText("Severity")).toHaveValue("high");
    expect(screen.getByLabelText("Fix by")).toHaveDisplayValue("Overdue only");
    expect(
      screen.getByRole("heading", { name: "No defects match these filters" }),
    ).toBeInTheDocument();
  });

  it("marks an open defect past its day as overdue and anchors its remarks to it", async () => {
    data.loadDefects.mockResolvedValue([DEFECT]);
    await list({ tab: "defects" });
    const row = screen
      .getByRole("link", { name: "Cart total is wrong" })
      .closest("tr")!;
    expect(row).toHaveTextContent("Overdue");
    expect(row).toHaveTextContent("Nobody yet");
    const badge = within(row).getByRole("button");
    expect(badge).toHaveAttribute("data-anchor", `defect:${ID}`);
    expect(badge).toHaveAttribute("data-goto", `/tech/defects/${ID}`);
  });

  it("says so when the list could not be loaded, which is not an empty list", async () => {
    data.loadIncidents.mockResolvedValue(null);
    await list({ tab: "incidents" });
    expect(
      screen.getByText(/The incidents could not be loaded/),
    ).toBeInTheDocument();
  });

  it("offers the Founder a new project (P2-T11)", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    await list();
    expect(
      screen.getByRole("link", { name: /New project/ }),
    ).toBeInTheDocument();
  });
});

describe("the projects of a branch (P:1399-1402)", () => {
  const NOW = new Date("2026-12-28T06:00:00Z");
  beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  const row = (n: number, change: Partial<TechProjectRow> = {}) => ({
    ...ROW,
    id: `p${n}`,
    code: `PRJ-000${n}`,
    needs_approval: false,
    ...change,
  });
  const waiting = (n: number, since: string, change = {}) =>
    row(n, {
      status: "awaiting_approval",
      waiting_since: since,
      approver_id: PERSON,
      approver: { id: PERSON, name: "Arjun K." },
      needs_approval: true,
      ...change,
    });
  const ROWS = [
    row(1, { status: "live" }),
    row(2, { status: "build", brand: { name: "Demo Foods" } }),
    waiting(3, "2026-12-25T06:00:00Z"),
    waiting(4, "2026-12-22T06:00:00Z"),
    waiting(5, "2026-12-01T06:00:00Z", {
      approved_at: "2026-12-24T06:00:00Z",
      waiting_since: null,
      needs_approval: false,
    }),
    row(6, { status: "uat" }),
    row(7, { status: "live" }),
  ];
  const may = (edit: boolean, decide: readonly string[] = []) =>
    data.loadRowRights.mockImplementation(
      async (rows: TechProjectRow[]) =>
        new Map(
          rows.map((r) => [r.id, { edit, decide: decide.includes(r.id) }]),
        ),
    );
  const codes = () =>
    [...document.querySelectorAll("[data-project-code]")].map((r) =>
      r.getAttribute("data-project-code")!.slice(-1),
    );
  const at = (n: number) =>
    document.querySelector<HTMLElement>(`[data-project-code="PRJ-000${n}"]`)!;
  const strip = () =>
    screen.getByRole("group", { name: "Kiganto Tech in numbers" });
  const PROPOSAL = {
    name: "Store",
    kind: "website",
    brand_id: ID,
    description: "Twenty pages.",
    proposal_version: 3,
  };

  beforeEach(() => data.loadTechProjects.mockResolvedValue(ROWS));

  it("puts what waits first, the longest on top, with whom it waits for, red from five days", async () => {
    await list();
    expect(codes()).toEqual(["4", "3", "1", "2", "5", "6", "7"]);
    const late = within(at(4)).getByText("6 days · Arjun K.");
    expect(late).toHaveClass("text-status-critical");
    expect(within(at(3)).getByText("3 days · Arjun K.")).not.toHaveClass(
      "text-status-critical",
    );
    expect(at(5)).toHaveTextContent("approved, not sent");
    expect(at(5)).toHaveTextContent("Not waiting");
  });

  it("counts the whole branch above the list, whatever is filtered", async () => {
    await list({ status: "making" });
    expect(codes()).toEqual(["2", "6"]);
    expect(strip()).toHaveTextContent(
      "2 Waiting for approval 1 approved, not sent",
    );
    expect(strip()).toHaveTextContent("2 In build or UAT");
    expect(strip()).toHaveTextContent("2 Live");
    cleanup();
    await list({ q: "demo" });
    expect(codes()).toEqual(["2"]);
    expect(strip()).toHaveTextContent("2 Live");
  });

  it("asks for no value, and has no place for one, for whoever may not read it (docs/04 §6)", async () => {
    await list();
    expect(loadProjectValues).not.toHaveBeenCalled();
    expect(document.body).not.toHaveTextContent(/value/i);
  });

  it("adds up what is known, and says what is left out", async () => {
    requireMe.mockResolvedValue(meFor("account_manager"));
    loadProjectValues.mockResolvedValue(new Map([["p1", 4_000_000]]));
    await list();
    expect(strip()).toHaveTextContent(
      "₹40,000 Value of live projects 1 not shown to you",
    );
    expect(at(1)).toHaveTextContent("₹40,000");
    expect(at(7)).toHaveTextContent("Not shown");
    cleanup();
    loadProjectValues.mockResolvedValue(null);
    await list();
    expect(strip()).toHaveTextContent("Not loaded Value of live projects");
  });

  it("offers the next step to whoever may change the project, and takes it only from where it stood", async () => {
    may(true);
    await list();
    const steps = ROWS.map((r, i) =>
      within(at(i + 1))
        .queryAllByRole("button")
        .map((b) => b.textContent)
        .filter(Boolean),
    );
    // Live: nothing more. Waiting: not before its approval.
    expect(steps).toEqual([
      [],
      ["Move to UAT"],
      [],
      [],
      ["Mark the proposal sent"],
      ["Move to live"],
      [],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Move to live" }));
    await waitFor(() =>
      expect(server.sent).toEqual([{ id: "p6", from: "uat", to: "live" }]),
    );
  });

  it("shows no button to a reader, and says when that could not be asked", async () => {
    await list();
    expect(
      screen.queryByRole("button", { name: /^(Move|Approve)/ }),
    ).toBeNull();
    cleanup();
    data.loadRowRights.mockResolvedValue(null);
    await list();
    expect(screen.getByRole("alert")).toHaveTextContent(/no buttons show/);
  });

  it("lets the approver approve what the window shows, and nothing else", async () => {
    may(false, ["p4"]);
    data.loadProposals.mockResolvedValue(new Map([["p4", PROPOSAL]]));
    server.answer = () => ({ saved: true });
    await list();
    expect(data.loadProposals).toHaveBeenCalledWith(["p4", "p3"]);
    expect(
      screen.getAllByRole("button", { name: /^Approve proposal/ }),
    ).toHaveLength(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Approve proposal of PRJ-0004" }),
    );
    const window = await screen.findByRole("dialog", { name: "Store" });
    expect(window).toHaveTextContent("Twenty pages.");
    expect(window).toHaveTextContent("a value that you cannot see");
    expect(
      within(window).getByRole("link", { name: /Return it/ }),
    ).toHaveAttribute("href", "/tech/projects/PRJ-0004#approval");
    fireEvent.click(within(window).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(server.sent[0]).toMatchObject({ id: "p4", decision: "approve" });
    expect(JSON.parse(server.sent[0].seen)).toEqual(PROPOSAL);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks for no approval while the value could not be loaded, and does not call it hidden", async () => {
    requireMe.mockResolvedValue(meFor("business_head"));
    may(false, ["p4"]);
    data.loadProposals.mockResolvedValue(new Map([["p4", PROPOSAL]]));
    loadProjectValues.mockResolvedValue(null);
    await list();
    fireEvent.click(screen.getByRole("button", { name: /^Approve proposal/ }));
    const window = await screen.findByRole("dialog");
    expect(window).toHaveTextContent("ValueNot loaded");
    expect(window).toHaveTextContent("Reload the page before you approve");
    expect(window).not.toHaveTextContent("a value that you cannot see");
    expect(
      within(window).queryByRole("button", { name: "Approve" }),
    ).toBeNull();
  });

  it("goes on to the page of the other branch when the address is about that one", async () => {
    data.otherBranch.mockResolvedValue("ai_studio");
    await expect(
      list({ tab: "defects", project: "PRJ-0009", thread: "not-an-id" }),
    ).rejects.toThrow(
      "REDIRECT /ai?tab=defects&project=PRJ-0009&thread=not-an-id",
    );
    expect(data.otherBranch).toHaveBeenCalledWith("tech", {
      project: "PRJ-0009",
      thread: null,
    });
    data.otherBranch.mockResolvedValue(null);
    await list();
    expect(at(1)).not.toBeNull();
  });

  it("asks an approver to read a proposal again that changed while the window was open", async () => {
    may(false, ["p4"]);
    data.loadProposals.mockResolvedValue(new Map([["p4", PROPOSAL]]));
    const { rerender } = await list();
    fireEvent.click(screen.getByRole("button", { name: /^Approve proposal/ }));
    await screen.findByRole("dialog");
    data.loadProposals.mockResolvedValue(
      new Map([["p4", { ...PROPOSAL, proposal_version: 4 }]]),
    );
    rerender(await TechPage({ searchParams: Promise.resolve({}) }));
    const press = async (times: number) => {
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      await waitFor(() => expect(server.sent).toHaveLength(times));
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled(),
      );
      return JSON.parse(server.sent[times - 1].seen).proposal_version;
    };
    expect(await press(1)).toBe(3);
    fireEvent.click(screen.getByRole("button", { name: "I have read it" }));
    expect(await press(2)).toBe(4);
  });

  it("has no finding of axe, with every button and the window open", async () => {
    may(true, ["p3", "p4"]);
    data.loadProposals.mockResolvedValue(new Map([["p4", PROPOSAL]]));
    await list();
    expect(namesWithoutTheirText(document.body)).toEqual([]);
    expect(await axeFindings(document.body)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /^Approve proposal/ }));
    expect(await axeFindings(await screen.findByRole("dialog"))).toEqual([]);
  });

  it("leads to the project when the proposal was not read, or is not the one of the row", async () => {
    may(false, ["p4"]);
    // Not read, or changed between the two reads: the row shows another brand.
    for (const read of [
      new Map(),
      new Map([["p4", { ...PROPOSAL, brand_id: PERSON }]]),
    ]) {
      data.loadProposals.mockResolvedValue(read);
      await list();
      expect(
        screen.getByRole("link", { name: "Decide on the proposal" }),
      ).toHaveAttribute("href", "/tech/projects/PRJ-0004#approval");
      expect(
        screen.queryByRole("button", { name: /^Approve proposal/ }),
      ).toBeNull();
      cleanup();
    }
  });
});

describe("/tech/projects/[code]", () => {
  it("gives a reader the facts and no form", async () => {
    await project();
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getByText("Not asked for yet")).toBeInTheDocument();
    expect(screen.getByText("No open defects recorded.")).toBeInTheDocument();
  });

  it("lets the lead side ask for the approval, naming only people who may approve", async () => {
    data.loadRights.mockResolvedValue(LEAD);
    data.loadPeople.mockResolvedValue([
      { id: PERSON, name: "Dev T.", can_fix: true, can_approve: true },
      { id: ID, name: "Priya F.", can_fix: true, can_approve: false },
    ]);
    await project();
    const ask = screen.getByRole("form", { name: "Ask for the approval" });
    expect(
      within(ask)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Choose an approver", "Dev T."]);
    expect(
      screen.queryByRole("button", { name: "Mark the proposal sent" }),
    ).toBeNull();
  });

  it("offers sending once it is approved, and says by whom", async () => {
    data.loadRights.mockResolvedValue(LEAD);
    await project({
      status: "awaiting_approval",
      approved_at: "2026-12-24T04:30:00Z",
      needs_approval: false,
      approved_by: { id: PERSON, name: "Dev T." },
    });
    expect(
      screen.getByRole("button", { name: "Mark the proposal sent" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Approved by Dev T\./)).toBeInTheDocument();
    expect(
      screen.queryByRole("form", { name: "Ask for the approval" }),
    ).toBeNull();
  });

  it("offers no work on a hold whose proposal lost its approval, and does once it has one (L-1)", async () => {
    data.loadRights.mockResolvedValue(LEAD);
    const steps = async (needs_approval: boolean) => {
      await project({ status: "on_hold", needs_approval });
      const buttons = within(
        screen.getByRole("form", { name: "Move the project" }),
      ).getAllByRole("button");
      cleanup();
      return buttons.map((button) => button.textContent);
    };
    expect(await steps(true)).toEqual([
      "Move to proposal drafting",
      "Cancel the project",
    ]);
    expect(await steps(false)).toContain("Move to build");
  });

  it("gives the approver the decision and nothing of the lead's", async () => {
    data.loadRights.mockResolvedValue({ ...NONE, can_decide: true });
    await project({ status: "awaiting_approval" });
    expect(
      screen.getAllByRole("form").map((f) => f.getAttribute("aria-label")),
    ).toEqual(["Decide on the proposal"]);
  });

  it("looks the same for a project that does not exist and one that is hidden", async () => {
    data.loadTechProject.mockResolvedValue("missing");
    render(await ProjectPage({ params: Promise.resolve({ code: "X" }) }));
    expect(
      screen.getByRole("heading", { name: "Project not found" }),
    ).toBeInTheDocument();
  });
});

describe("records", () => {
  it("gives a developer the fix and the title, and not the severity", async () => {
    data.loadRights.mockResolvedValue({ ...NONE, can_work: true });
    await defect();
    expect(
      screen.getByRole("button", { name: "Mark fixed" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Severity")).toBeNull();
    expect(screen.getByText("Overdue", { exact: false })).toBeInTheDocument();
  });

  it("says when a defect was closed without a fix", async () => {
    await defect({ status: "closed" });
    expect(screen.getByText("Closed without a fix")).toBeInTheDocument();
  });

  it("keeps every choice after a refused save, and sends it again", async () => {
    data.loadRights.mockResolvedValue(LEAD);
    data.loadPeople.mockResolvedValue([
      { id: PERSON, name: "Dev T.", can_fix: true, can_approve: true },
    ]);
    server.answer = (values) => ({ error: "Refused", values });
    await defect();
    const form = screen.getByRole("form", { name: "Change the details" });
    fireEvent.change(within(form).getByLabelText("Severity"), {
      target: { value: "low" },
    });
    fireEvent.change(within(form).getByLabelText(/^Fixer/), {
      target: { value: PERSON },
    });
    const save = within(form).getByRole("button", { name: "Save changes" });
    fireEvent.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("Refused");
    await waitFor(() =>
      expect(within(form).getByLabelText("Severity")).toHaveValue("low"),
    );
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1]).toEqual(server.sent[0]);
    expect(server.sent[1]).toMatchObject({ severity: "low", owner_id: PERSON });
  });

  it("keeps a tick box as chosen after a refused save", async () => {
    data.loadRights.mockResolvedValue(LEAD);
    server.answer = (values) => ({ error: "Refused", values });
    await project();
    const form = screen.getByRole("form", { name: "Documentation" });
    fireEvent.click(within(form).getByRole("checkbox"));
    fireEvent.click(
      within(form).getByRole("button", { name: "Save documentation" }),
    );
    await screen.findByRole("alert");
    await waitFor(() =>
      expect(within(form).getByRole("checkbox")).toBeChecked(),
    );
  });

  it("asks for the project first, then shows its form to people who work on it", async () => {
    data.loadProjectOptions.mockResolvedValue([
      { id: "PRJ-0001", label: "PRJ-0001 · Store" },
    ]);
    const open = async (query: Record<string, string>) =>
      render(
        await NewRecordPage({
          params: Promise.resolve({ kind: "defects" }),
          searchParams: Promise.resolve(query),
        }),
      );
    await open({});
    expect(
      screen.getByRole("form", { name: "Choose the project" }),
    ).toBeInTheDocument();
    cleanup();
    data.loadTechProject.mockResolvedValue(PROJECT);
    await open({ project: "PRJ-0001" });
    expect(
      screen.getByRole("heading", {
        name: "You can read this project, not add to it",
      }),
    ).toBeInTheDocument();
    cleanup();
    data.loadRights.mockResolvedValue({ ...NONE, can_work: true });
    await open({ project: "PRJ-0001" });
    const form = screen.getByRole("form", { name: "New defect" });
    expect(
      within(within(form).getByLabelText(/^Fixer/))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Nobody yet", "Asha Test (you)"]);
  });

  it("answers an unknown kind of record with not found", async () => {
    await expect(
      RecordPage({ params: Promise.resolve({ kind: "secrets", id: ID }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("a form left open while the row changes (review Q-1)", () => {
  const ref = {
    id: ID,
    code: "PRJ-0001",
    name: "Store",
    unit: { code: "tech" },
  };
  const RELEASE: Release = {
    id: ID,
    version: "1.0",
    released_at: "2026-12-24T04:30:00Z",
    rolled_back: false,
    caused_incident: false,
    notes: "Old notes",
    project: ref,
  };
  const INCIDENT: Incident = {
    id: ID,
    severity: "high",
    started_at: "2026-12-24T04:30:00Z",
    restored_at: null,
    cause: "Old cause",
    release_id: null,
    release: null,
    project: ref,
  };
  const EVALUATION: Evaluation = {
    id: ID,
    metric: "accuracy",
    value: 0.5,
    target: null,
    run_at: "2026-12-24T04:30:00Z",
    release_id: null,
    release: null,
    project: ref,
  };
  const CASES = [
    [
      "projects",
      PROJECT,
      { description: "Scope of the Team Lead", health: "green" },
      "description",
      /^Project name/,
    ],
    ["defects", DEFECT, { severity: "low" }, "severity", "What goes wrong"],
    ["releases", RELEASE, { notes: "New notes" }, "notes", "Version"],
    ["incidents", INCIDENT, { severity: "low" }, "severity", /^Root cause/],
    ["evaluations", EVALUATION, { value: 0.9 }, "value", "Metric"],
  ] as const;

  const pageOf = async (kind: string, row: object) => {
    if (kind === "projects") {
      data.loadTechProject.mockResolvedValue(row);
      return ProjectPage({ params: Promise.resolve({ code: "PRJ-0001" }) });
    }
    data.loadRecord.mockResolvedValue(row);
    return RecordPage({ params: Promise.resolve({ kind, id: ID }) });
  };
  const open = () => screen.getByRole("form", { name: "Change the details" });
  const save = async (times: number) => {
    fireEvent.click(
      within(open()).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() => expect(server.sent).toHaveLength(times));
    // The answer has arrived: until then every button is disabled.
    await waitFor(() =>
      expect(
        within(open()).getByRole("button", { name: "Save changes" }),
      ).toBeEnabled(),
    );
    return server.sent[times - 1];
  };

  it.each(CASES)(
    "%s: keeps the version its fields were filled from",
    async (kind, row, change, field, typedIn) => {
      data.loadRights.mockResolvedValue(LEAD);
      server.answer = (values) => ({ error: "Refused", stale: true, values });
      const { rerender } = render(await pageOf(kind, row));
      const start = within(open()).getByLabelText(typedIn);
      fireEvent.change(start, { target: { value: "Mine" } });
      if (kind === "projects")
        fireEvent.change(within(open()).getByLabelText("Health"), {
          target: { value: "green" },
        });
      // Someone else saves, and another form on the page refreshes it.
      const newer = { ...row, ...change };
      rerender(await pageOf(kind, newer));
      const first = await save(1);
      expect(first.seen).toBe(rowVersion(kind, row));
      expect(first[field]).not.toBe(String(newer[field as never]));
      await within(open()).findByRole("alert");
      expect((await save(2)).seen).toBe(rowVersion(kind, row));
      expect(within(open()).getByLabelText(typedIn)).toHaveValue("Mine");

      // Loading the new values replaces the typed ones, with their version.
      fireEvent.click(
        within(open()).getByRole("button", { name: "Load the new values" }),
      );
      expect(within(open()).getByLabelText(typedIn)).not.toHaveValue("Mine");
      const own = { ...newer, [field]: "own" };
      server.answer = () => ({ saved: true, version: rowVersion(kind, own) });
      const third = await save(3);
      expect(third.seen).toBe(rowVersion(kind, newer));
      expect(third[field]).toBe(String(newer[field as never]));

      // The person's own save moves the version on; nobody else's does.
      rerender(await pageOf(kind, newer));
      expect((await save(4)).seen).toBe(rowVersion(kind, own));
    },
  );

  it("fills the fields with what the own save stored", async () => {
    data.loadRights.mockResolvedValue(LEAD);
    const stored = { ...DEFECT, title: "Cart" };
    server.answer = () => ({
      saved: true,
      version: rowVersion("defects", stored),
    });
    const { rerender } = render(await pageOf("defects", DEFECT));
    fireEvent.change(within(open()).getByLabelText("What goes wrong"), {
      target: { value: "  Cart  " },
    });
    await save(1);
    rerender(await pageOf("defects", stored));
    await waitFor(() =>
      expect(within(open()).getByLabelText("What goes wrong")).toHaveValue(
        "Cart",
      ),
    );
    expect(
      within(open()).queryByRole("button", { name: "Load the new values" }),
    ).toBeNull();
    expect((await save(2)).seen).toBe(rowVersion("defects", stored));
  });

  it("does not refuse itself after another form of the page saved", async () => {
    data.loadRights.mockResolvedValue(LEAD);
    const { rerender } = render(await pageOf("projects", PROJECT));
    fireEvent.change(within(open()).getByLabelText(/^Project name/), {
      target: { value: "Shop" },
    });
    rerender(
      await pageOf("projects", {
        ...PROJECT,
        docs_complete: true,
        status: "awaiting_approval",
      }),
    );
    expect(
      screen.queryByRole("button", { name: "Load the new values" }),
    ).toBeNull();
    expect(within(open()).getByLabelText(/^Project name/)).toHaveValue("Shop");
  });
});

describe("the approval is for what the page showed (review S-2, S-3)", () => {
  const decide = () =>
    screen.getByRole("form", { name: "Decide on the proposal" });
  const waiting = { ...PROJECT, status: "awaiting_approval" as const };
  const pageOf = async (row: TechProjectDetail) => {
    data.loadTechProject.mockResolvedValue(row);
    return ProjectPage({ params: Promise.resolve({ code: "PRJ-0001" }) });
  };
  const approve = async (times: number) => {
    fireEvent.change(within(decide()).getByLabelText("Decision"), {
      target: { value: "approve" },
    });
    fireEvent.click(
      within(decide()).getByRole("button", { name: "Save decision" }),
    );
    await waitFor(() => expect(server.sent).toHaveLength(times));
    await waitFor(() =>
      expect(
        within(decide()).getByRole("button", { name: "Save decision" }),
      ).toBeEnabled(),
    );
    return JSON.parse(server.sent[times - 1].seen) as Record<string, unknown>;
  };

  it("sends the proposal as it was when the page opened, until the person has read the new one", async () => {
    data.loadRights.mockResolvedValue({ ...NONE, can_decide: true });
    const { rerender } = render(
      await pageOf({ ...waiting, description: "Line one\nLine two" }),
    );
    rerender(
      await pageOf({
        ...waiting,
        description: "Scope v2",
        proposal_version: 4,
      }),
    );
    expect(await approve(1)).toEqual({
      name: "Store",
      kind: "website",
      brand_id: ID,
      description: "Line one\nLine two",
      proposal_version: 3,
    });
    fireEvent.click(
      within(decide()).getByRole("button", { name: "I have read them" }),
    );
    expect(await approve(2)).toMatchObject({
      description: "Scope v2",
      proposal_version: 4,
    });
  });

  it("tells an approver who cannot read the value that there may be one", async () => {
    data.loadRights.mockResolvedValue({ ...NONE, can_decide: true });
    render(await pageOf(waiting));
    expect(screen.getByText(/a value that you cannot see/)).toBeInTheDocument();
    cleanup();
    requireMe.mockResolvedValue(meFor("business_head"));
    render(await pageOf(waiting));
    expect(screen.queryByText(/a value that you cannot see/)).toBeNull();
  });
});

describe("on a phone (375 px)", () => {
  it("keeps the hidden heading text inside the frame that scrolls", async () => {
    data.loadTechProjects.mockResolvedValue([ROW]);
    data.loadDefects.mockResolvedValue([DEFECT]);
    const lists: Record<string, string>[] = [{}, { tab: "defects" }];
    for (const params of lists) {
      await list(params);
      const frame = screen.getByRole("region", {
        name: params.tab ? "Defects" : "Projects",
      });
      expect(frame.querySelector(".sr-only")).not.toBeNull();
      expect(frame).toHaveClass("relative", "overflow-x-auto");
      cleanup();
    }
  });
});

describe("what the project page says it leaves out (review Q-6)", () => {
  it("says so when there are more than ten, and not when there are ten", async () => {
    const rows = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ ...DEFECT, id: `${ID}${i}` }));
    data.loadDefects.mockResolvedValue(rows(11));
    await project();
    expect(screen.getAllByRole("link", { name: DEFECT.title })).toHaveLength(
      10,
    );
    expect(
      screen.getByText(/^Showing 10, the first to be fixed\./),
    ).toBeInTheDocument();
    cleanup();
    data.loadDefects.mockResolvedValue(rows(10));
    await project();
    expect(screen.queryByText(/^Showing 10/)).toBeNull();
  });

  it("asks the database for the newest run of each metric", async () => {
    await project();
    expect(data.loadLatestEvaluations).toHaveBeenCalledWith(ID);
    expect(data.loadEvaluations).not.toHaveBeenCalled();
  });

  it("says that the rights or the people could not be loaded", async () => {
    data.loadRights.mockResolvedValue(null);
    await project();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /What you may change on this project could not be loaded/,
    );
    cleanup();
    await defect();
    expect(screen.getByRole("alert")).toHaveTextContent(/could not be loaded/);
    cleanup();
    data.loadRights.mockResolvedValue(LEAD);
    data.loadPeople.mockResolvedValue(null);
    await project();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /The people to choose from could not be loaded/,
    );
  });

  it("lets the lead side change a milestone, and a reader not", async () => {
    data.loadMilestones.mockResolvedValue([
      {
        id: ID,
        name: "Beta",
        due_on: "2030-01-15",
        status: "planned",
        acceptance_criteria: null,
        accepted_at: null,
        accepted_by: null,
        accept_barred_ids: null,
      },
    ]);
    const edit = () =>
      screen.queryByRole("form", { name: "Change the milestone Beta" });
    data.loadRights.mockResolvedValue(LEAD);
    await project();
    expect(within(edit()!).getByLabelText("Due")).toHaveValue("2030-01-15");
    cleanup();
    data.loadRights.mockResolvedValue(NONE);
    await project();
    expect(edit()).toBeNull();
  });

  it("offers no accepting to whoever handed the milestone in", async () => {
    const milestone = {
      id: ID,
      name: "Beta",
      due_on: "2027-01-15",
      status: "submitted",
      acceptance_criteria: null,
      accepted_at: null,
      accepted_by: null,
      accept_barred_ids: [meFor("team_lead").person.id],
    };
    data.loadRights.mockResolvedValue(LEAD);
    data.loadMilestones.mockResolvedValue([milestone]);
    await project();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    cleanup();
    data.loadMilestones.mockResolvedValue([
      { ...milestone, accept_barred_ids: [ID] },
    ]);
    await project();
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
  });
});

const AI = { code: "ai", name: "Kiganto AI", tech: true, needsBrand: false };
const TECH = { code: "tech", name: "Tech", tech: true, needsBrand: false };
const AGENCY = { code: "seo", name: "SEO", tech: false, needsBrand: false };
const CHOICES = {
  departments: [AGENCY],
  brands: [{ id: ID, label: "Demo Foods" }],
  owners: [{ id: PERSON, label: "Priya F." }],
  steps: ["Research", "Strategy", "Planning", "Execution", "Reporting"],
};
const options = (label: string) =>
  within(screen.getByLabelText(label))
    .getAllByRole("option")
    .map((option) => option.textContent);

const newProject = (params: Record<string, string> = {}) =>
  NewProjectPage({ searchParams: Promise.resolve(params) });

describe("/tech/projects/new", () => {
  it("is for the people who add projects", async () => {
    requireMe.mockResolvedValue(meFor("employee", "tech"));
    render(await newProject());
    expect(denied()).toBeInTheDocument();
    expect(data.loadNewProjectChoices).not.toHaveBeenCalled();
  });

  it("starts a Tech lead on their own team, at proposal drafting", async () => {
    data.loadNewProjectChoices.mockResolvedValue({
      ...CHOICES,
      departments: [AGENCY, AI, TECH],
    });
    render(await newProject());
    expect(options("Team")).toEqual(["Choose a team", "Kiganto AI", "Tech"]);
    expect(screen.getByLabelText("Team")).toHaveValue("tech");
    expect(screen.getByLabelText("Starts at")).toHaveValue("proposal_drafting");
    cleanup();
    // Opened from Kiganto AI by someone who has both; from elsewhere they choose.
    requireMe.mockResolvedValue(meFor("operations_head"));
    render(await newProject({ branch: "ai" }));
    expect(screen.getByLabelText("Team")).toHaveValue("ai");
    cleanup();
    render(await newProject());
    expect(screen.getByLabelText("Team")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Team"), {
      target: { value: "tech" },
    });
    // A proposal has no days yet: the steps are offered, not ticked.
    expect(
      screen.getByRole("checkbox", { name: "Start with the five steps" }),
    ).not.toBeChecked();
    expect(document.querySelector('input[name="steps"]')).toHaveValue("[]");
  });
});

describe("/projects/new, for every department (S-6, Q-33)", () => {
  const open = async (choices: object | null) => {
    data.loadNewProjectChoices.mockResolvedValue(choices);
    render(await NewAnyProjectPage());
  };
  const day = (step: string) =>
    screen.getByLabelText(new RegExp(`${step}, due$`));
  const sentSteps = () =>
    JSON.parse(
      document.querySelector<HTMLInputElement>('input[name="steps"]')!.value,
    ) as { name: string; due_on: string }[];

  it("offers a Team Lead their department, at planning, with no word of a proposal", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "seo"));
    await open(CHOICES);
    expect(screen.getByLabelText("Department")).toHaveValue("seo");
    expect(options("Starts at")).toEqual([
      "Planning",
      "Active: the work has begun",
    ]);
    expect(options("Brand")[0]).toBe("Internal, no brand");
    expect(screen.getByLabelText("Brand")).not.toBeRequired();
  });

  it("asks an Account Manager for the brand (S-18)", async () => {
    requireMe.mockResolvedValue(meFor("account_manager"));
    await open({
      ...CHOICES,
      departments: [AGENCY, TECH].map((d) => ({ ...d, needsBrand: true })),
    });
    expect(screen.getByLabelText("Brand")).toBeRequired();
    expect(screen.getByLabelText("Department")).toHaveValue("");
    expect(screen.getByLabelText("Starts at")).toHaveValue("planning");
  });

  it("has the steps ticked, asks for each day, and fills them once start and end are known", async () => {
    await open(CHOICES);
    expect(
      screen.getByRole("checkbox", { name: "Start with the five steps" }),
    ).toBeChecked();
    expect(day("Research")).toHaveValue("");
    expect(day("Research")).toBeRequired();
    fireEvent.change(screen.getByLabelText("Start (optional)"), {
      target: { value: "2027-02-01" },
    });
    expect(day("Reporting")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Target end (optional)"), {
      target: { value: "2027-02-10" },
    });
    expect(day("Research")).toHaveValue("2027-02-02");
    expect(day("Reporting")).toHaveValue("2027-02-10");
    // A day the person typed stays when the end moves.
    fireEvent.change(day("Strategy"), { target: { value: "2027-02-03" } });
    fireEvent.change(screen.getByLabelText("Target end (optional)"), {
      target: { value: "2027-02-20" },
    });
    expect(day("Strategy")).toHaveValue("2027-02-03");
    expect(day("Reporting")).toHaveValue("2027-02-20");
    expect(sentSteps()).toEqual([
      { name: "Research", due_on: "2027-02-04" },
      { name: "Strategy", due_on: "2027-02-03" },
      { name: "Planning", due_on: "2027-02-12" },
      { name: "Execution", due_on: "2027-02-16" },
      { name: "Reporting", due_on: "2027-02-20" },
    ]);
  });

  it("sends none when the tick is out, and keeps tick and days after a refused save", async () => {
    server.answer = (values) => ({ values, error: "Refused" });
    await open(CHOICES);
    fireEvent.change(day("Planning"), { target: { value: "2027-02-05" } });
    const form = screen.getByRole("form", { name: "New project" });
    fireEvent.submit(form);
    expect(await screen.findByText("Refused")).toBeInTheDocument();
    expect(server.sent[0]).toMatchObject({ page: "projects", team: "seo" });
    expect(day("Planning")).toHaveValue("2027-02-05");
    const tick = screen.getByRole("checkbox", {
      name: "Start with the five steps",
    });
    expect(tick).toBeChecked();
    fireEvent.click(tick);
    expect(screen.queryByLabelText(/Planning, due/)).toBeNull();
    fireEvent.submit(form);
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1].steps).toBe("[]");
    await waitFor(() => expect(tick).not.toBeChecked());
  });

  it("follows the setting: other names, another number, or none", async () => {
    await open({ ...CHOICES, steps: ["Brief", "Shoot"] });
    expect(
      screen.getByRole("checkbox", { name: "Start with the two steps" }),
    ).toBeChecked();
    expect(day("Shoot")).toBeInTheDocument();
    cleanup();
    await open({ ...CHOICES, steps: [] });
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("is closed to whoever may add none, and says when it could not be loaded", async () => {
    await open({ ...CHOICES, departments: [] });
    expect(denied()).toBeInTheDocument();
    cleanup();
    await open(null);
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByRole("form")).toBeNull();
  });
});
