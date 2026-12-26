import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { Defect, TechProjectDetail } from "./_lib/data";
import NewRecordPage from "./[kind]/new/page";
import RecordPage from "./[kind]/[id]/page";
import TechPage from "./page";
import ProjectPage from "./projects/[code]/page";
import NewProjectPage from "./projects/new/page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const data = vi.hoisted(() => ({
  loadTechProjects: vi.fn(),
  loadProjectOptions: vi.fn(),
  loadDefects: vi.fn(),
  loadReleases: vi.fn(),
  loadIncidents: vi.fn(),
  loadEvaluations: vi.fn(),
  loadRecord: vi.fn(),
  loadTechProject: vi.fn(),
  loadRights: vi.fn(),
  loadPeople: vi.fn(),
  loadMilestones: vi.fn(),
  loadMembers: vi.fn(),
  loadFixHours: vi.fn(),
  loadNewProjectOptions: vi.fn(),
}));
vi.mock("./_lib/data", () => ({
  ...data,
  LIST_LIMIT: 200,
  NO_FILTERS: {
    project: null,
    severity: null,
    state: null,
    late: false,
    metric: null,
  },
}));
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
  useRouter: () => ({ refresh: vi.fn() }),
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
vi.mock("@/components/threads/PageRemarksBar", () => ({
  PageRemarksBar: ({ pageKey }: { pageKey: string }) => (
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
  approval_requested_by: null,
};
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
  project: { id: ID, code: "PRJ-0001", name: "Store" },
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
    data.loadTechProjects.mockResolvedValue([PROJECT]);
    await list();
    const row = screen.getByRole("link", { name: /PRJ-0001/ }).closest("tr")!;
    expect(row).toHaveTextContent("not reviewed");
    expect(row).toHaveTextContent("Brand hidden");
    expect(row).toHaveTextContent("Not confirmed");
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
      project: "PRJ-0001",
      severity: "high",
      state: null,
      late: true,
      metric: null,
    });
    expect(screen.getByLabelText("Severity")).toHaveValue("high");
    expect(screen.getByLabelText("Overdue only")).toBeChecked();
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

  it("offers the Founder, who reads projects, nothing to add", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    await list();
    expect(screen.queryByRole("link", { name: /New project/ })).toBeNull();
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

describe("/tech/projects/new", () => {
  it("is for the people who add projects", async () => {
    requireMe.mockResolvedValue(meFor("employee", "tech"));
    render(await NewProjectPage());
    expect(denied()).toBeInTheDocument();
    expect(data.loadNewProjectOptions).not.toHaveBeenCalled();
  });

  it("starts a Tech lead on their own team, at proposal drafting", async () => {
    data.loadNewProjectOptions.mockResolvedValue({ brands: [], owners: [] });
    render(await NewProjectPage());
    expect(screen.getByLabelText("Team")).toHaveValue("tech");
    expect(screen.getByLabelText("Starts at")).toHaveValue("proposal_drafting");
  });
});
