import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { Rights } from "../../tech/_lib/model";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const loadProject = vi.fn();
vi.mock("../_lib/data", () => ({ loadProject: () => loadProject() }));
vi.mock("../../tech/actions", () => ({
  addMilestone: async () => ({}),
  moveMilestone: async () => ({}),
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

  it("says so when the rights could not be asked", async () => {
    await show("submitted", null);
    expect(steps()).toEqual([]);
    expect(screen.getByText(/could not be checked/)).toBeInTheDocument();
  });
});
