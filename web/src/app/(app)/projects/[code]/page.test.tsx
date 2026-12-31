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
import type { Rights } from "../../tech/_lib/model";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const loadProject = vi.fn();
vi.mock("../_lib/data", () => ({ loadProject: () => loadProject() }));
const sent: Record<string, FormDataEntryValue>[] = [];
vi.mock("../../tech/actions", () => {
  const action = async (_previous: object, data: FormData) => {
    sent.push(Object.fromEntries(data));
    return {};
  };
  return Object.fromEntries(
    [
      "addMember",
      "addMilestone",
      "createProject",
      "moveMilestone",
      "moveProject",
      "saveMilestone",
      "saveProject",
    ].map((name) => [name, action]),
  );
});
const loadPeople = vi.fn();
vi.mock("../../tech/_lib/data", () => ({
  loadPeople: (id: string) => loadPeople(id),
}));
vi.mock("@/components/access/RequestAccessPanel", () => ({
  RequestAccessPanel: (props: object) => (
    <p data-testid="request">{JSON.stringify({ ...props, actions: 0 })}</p>
  ),
}));
vi.mock("../../tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("../../tasks/_shared/AlertBadge", () => ({ AlertBadge: () => null }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: () => null,
}));

const { default: ProjectPage } = await import("./page");

const WORKER: Rights = {
  can_edit: false,
  can_work: true,
  can_lead: false,
  can_accept: false,
  can_decide: false,
};
const LEAD: Rights = {
  ...WORKER,
  can_edit: true,
  can_lead: true,
  can_accept: true,
};
const show = async (
  status: string,
  rights: Rights | null,
  barred: string[] | null = null,
  project: object = {},
) => {
  loadProject.mockResolvedValue({
    state: "found",
    project: {
      id: "p",
      code: "PRJ-0001",
      name: "Launch",
      kind: "campaign",
      status: "active",
      tech: false,
      owner_id: "o",
      owner: "Omkar F.",
      ...project,
    },
    rights,
    milestones: [
      {
        id: "m",
        name: "Beta",
        due_on: "2027-01-15",
        status,
        acceptance_criteria: null,
        accepted_at: null,
        accept_barred_ids: barred,
      },
    ],
    members: [],
    tasks: [],
  });
  render(await ProjectPage({ params: Promise.resolve({ code: "PRJ-0001" }) }));
};
const steps = () =>
  screen
    .queryAllByRole("form", { name: "Move the milestone Beta" })
    .flatMap((form) => within(form).getAllByRole("button"))
    .map((button) => button.textContent);

beforeEach(() => {
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("team_lead"));
  loadPeople.mockReset();
  loadPeople.mockResolvedValue([
    { id: "p1", name: "Priya F.", can_fix: true, can_approve: false },
  ]);
  sent.length = 0;
});
afterEach(cleanup);

describe("/projects/[code] milestones (P4-T01 with P4-T08)", () => {
  it("offers handing in to whoever works on the project, and no accepting", async () => {
    await show("planned", WORKER);
    expect(steps()).toEqual(["In progress", "Hand in"]);
    cleanup();
    await show("submitted", WORKER);
    expect(steps()).toEqual(["In progress"]);
  });

  it("offers accepting only once it is handed in", async () => {
    await show("planned", LEAD);
    expect(steps()).not.toContain("Accept");
    cleanup();
    await show("submitted", LEAD);
    expect(steps()).toContain("Accept");
  });

  it("offers it to nobody who handed it in or owned the project, but the Business Head", async () => {
    const lead = meFor("team_lead").person.id;
    await show("submitted", LEAD, [lead]);
    expect(steps()).not.toContain("Accept");
    expect(steps()).not.toContain("Ask for changes");
    cleanup();
    const head = meFor("business_head");
    requireMe.mockResolvedValue(head);
    await show("submitted", LEAD, [head.person.id]);
    expect(steps()).toContain("Accept");
  });

  it("shows no steps, and no empty column, to someone who only reads", async () => {
    await show("submitted", { ...WORKER, can_work: false });
    expect(steps()).toEqual([]);
    expect(
      screen.queryByRole("columnheader", { name: "Next step" }),
    ).not.toBeInTheDocument();
  });

  it("offers adding one to whoever may change the project, and to nobody else", async () => {
    await show("planned", LEAD);
    const form = screen.getByRole("form", { name: "Add a milestone" });
    expect(within(form).getByLabelText("Milestone")).toBeRequired();
    expect(within(form).getByLabelText("Due")).toBeRequired();
    expect(form.querySelector('input[name="project_id"]')).toHaveValue("p");
    cleanup();
    await show("planned", WORKER);
    expect(
      screen.queryByRole("form", { name: "Add a milestone" }),
    ).not.toBeInTheDocument();
    cleanup();
    await show("planned", null);
    expect(
      screen.queryByRole("form", { name: "Add a milestone" }),
    ).not.toBeInTheDocument();
  });

  it("lets whoever may change the project change the name and the due day, but not the day of an accepted one", async () => {
    const edit = () =>
      screen.queryByRole("form", { name: "Change the milestone Beta" });
    await show("missed", LEAD);
    const form = within(edit()!);
    expect(form.getByLabelText("Milestone")).toHaveValue("Beta");
    expect(form.getByLabelText("Due")).toHaveValue("2027-01-15");
    fireEvent.change(form.getByLabelText("Due"), {
      target: { value: "2027-01-20" },
    });
    fireEvent.click(form.getByRole("button", { name: "Save milestone" }));
    await waitFor(() =>
      expect(sent).toEqual([
        {
          id: "m",
          seen: JSON.stringify({ name: "Beta", due_on: "2027-01-15" }),
          name: "Beta",
          due_on: "2027-01-20",
        },
      ]),
    );
    cleanup();
    await show("accepted", LEAD);
    expect(within(edit()!).queryByLabelText("Due")).toBeNull();
    expect(within(edit()!).getByText(/does not change/)).toBeInTheDocument();
    for (const rights of [WORKER, null]) {
      cleanup();
      await show("planned", rights);
      expect(edit()).toBeNull();
    }
  });

  it("says so when the rights could not be asked", async () => {
    await show("submitted", null);
    expect(steps()).toEqual([]);
    expect(screen.getByText(/could not be checked/)).toBeInTheDocument();
  });
});

describe("/projects/[code] outside AI and Tech (S-6)", () => {
  const FORMS = ["Move the project", "Change the details", "Add a member"];
  const forms = () =>
    FORMS.filter((name) => screen.queryByRole("form", { name }));

  it("gives whoever may change it the forms of the AI and Tech page", async () => {
    await show("planned", LEAD);
    expect(forms()).toEqual(FORMS);
    const move = screen.getByRole("form", { name: "Move the project" });
    expect(
      within(move)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([
      "Move to done",
      "Move to planning",
      "Move to on hold",
      "Cancel the project",
    ]);
    const details = within(
      screen.getByRole("form", { name: "Change the details" }),
    );
    // The owner stays in the list although they are not among the people.
    expect(details.getByLabelText("Project owner")).toHaveValue("o");
    expect(details.getByLabelText("Health")).toHaveValue("");
    fireEvent.click(within(move).getByRole("button", { name: "Move to done" }));
    await waitFor(() =>
      expect(sent).toEqual([{ id: "p", from: "active", to: "done" }]),
    );
  });

  it("gives a reader none, and an AI or Tech project only the way to its page", async () => {
    await show("planned", WORKER);
    expect(forms()).toEqual([]);
    cleanup();
    await show("planned", LEAD, null, { tech: true, unit: "Kiganto Tech" });
    expect(forms()).toEqual([]);
    expect(loadPeople).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", {
        name: /defects and releases in Kiganto Tech$/,
      }),
    ).toHaveAttribute("href", "/tech/projects/PRJ-0001");
  });

  it("says so when the people could not be loaded, and shows no form without them", async () => {
    loadPeople.mockResolvedValue(null);
    await show("planned", LEAD);
    expect(forms()).toEqual(["Move the project"]);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /people to choose from could not be loaded/,
    );
  });
});

describe("/projects/[code] that is closed or not there (S-12)", () => {
  it("offers to ask for access, by the code of the address only", async () => {
    loadProject.mockResolvedValue({ state: "missing" });
    const open = async () => {
      render(
        await ProjectPage({ params: Promise.resolve({ code: "PRJ-0009" }) }),
      );
      return JSON.parse(screen.getByTestId("request").textContent!);
    };
    expect(await open()).toEqual({
      scopeType: "project",
      reference: "PRJ-0009",
      canRequest: true,
      actions: 0,
    });
  });
});
