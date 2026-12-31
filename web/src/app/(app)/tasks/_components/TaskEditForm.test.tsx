import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const sent: Record<string, string>[] = [];
let answer: (values: Record<string, string>) => object;
const act = vi.hoisted(
  () => async (_previous: object, data: FormData) =>
    (
      globalThis as unknown as { taskEditSend: (d: FormData) => object }
    ).taskEditSend(data),
);
vi.mock("../actions", () => ({ editTask: act }));
vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: act,
  editBlocker: act,
}));
vi.mock("@/app/(app)/handoffs/actions", () => ({
  requestHandoff: act,
  moveHandoff: act,
  makeHandoffTask: act,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { BlockerEditForm } from "./BlockerForms";
import { HandoffMoveForm, HandoffTaskForm } from "./HandoffForms";
import { TaskEditForm, type TaskEditFormProps } from "./TaskEditForm";

const TASK = {
  title: "Write the captions",
  description: "Ten captions",
  brand_id: "b1",
  project_id: "j1",
  assignee_id: "gone",
  reviewer_id: "",
  due: "2027-03-01T18:30",
  priority: "normal",
  effort: "s",
};
const PROPS: TaskEditFormProps = {
  taskId: "t1",
  rights: "all",
  inReview: false,
  task: TASK,
  people: [
    { id: "p1", label: "Jai" },
    { id: "p2", label: "Isha" },
  ],
  brands: [
    { id: "b1", label: "Demo Foods" },
    { id: "b2", label: "Test Threads" },
  ],
  projects: [
    { id: "j1", label: "Retainer", brandId: "b1" },
    { id: "j2", label: "Shoot", brandId: "b2" },
    { id: "j3", label: "Inside", brandId: null },
  ],
  names: {
    assignee: "Ravi",
    reviewer: "Isha",
    brand: "Demo Foods",
    project: "Retainer",
  },
};
const options = (label: string) =>
  [...(screen.getByLabelText(label) as HTMLSelectElement).options].map(
    (option) => option.text,
  );
async function submit(button: string) {
  const before = sent.length;
  fireEvent.click(screen.getByRole("button", { name: button }));
  await waitFor(() => expect(sent).toHaveLength(before + 1));
  return sent[before];
}

beforeEach(() => {
  sent.length = 0;
  answer = (values) => ({ error: "Refused", values });
  Object.assign(globalThis, {
    taskEditSend: (data: FormData) => {
      const values = Object.fromEntries(data) as Record<string, string>;
      sent.push(values);
      return answer(values);
    },
  });
});
afterEach(cleanup);

it("keeps an assignee who left as a choice, and offers the projects of the chosen brand", async () => {
  render(<TaskEditForm {...PROPS} />);
  expect(options("Assignee")).toEqual(["Ravi (now)", "Jai", "Isha"]);
  expect(options("Project")).toEqual(["No project", "Retainer", "Inside"]);
  fireEvent.change(screen.getByLabelText("Brand"), { target: { value: "b2" } });
  expect(options("Project")).toEqual(["No project", "Shoot", "Inside"]);
  const values = await submit("Save the task");
  expect(values).toMatchObject({ brand_id: "b2", project_id: "" });
  expect(JSON.parse(values.seen)).toEqual(TASK);
  // What was chosen is still there after the refusal.
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Brand")).toHaveValue("b2");
});

it("an old open form still says what it was filled with, until the new values are loaded", async () => {
  const { rerender } = render(<TaskEditForm {...PROPS} />);
  rerender(
    <TaskEditForm {...PROPS} task={{ ...TASK, title: "Other words" }} />,
  );
  expect(JSON.parse((await submit("Save the task")).seen).title).toBe(
    "Write the captions",
  );
  fireEvent.click(screen.getByRole("button", { name: "Load the new values" }));
  expect(screen.getByLabelText("Title")).toHaveValue("Other words");
  expect(JSON.parse((await submit("Save the task")).seen).title).toBe(
    "Other words",
  );
});

it("in review the person and the due time are not offered; a lead who hands on gets the people only", () => {
  const { rerender } = render(<TaskEditForm {...PROPS} inReview />);
  expect(screen.queryByLabelText("Assignee")).toBeNull();
  expect(screen.queryByLabelText("Due (IST)")).toBeNull();
  expect(screen.getByLabelText("Priority")).toBeInTheDocument();
  rerender(<TaskEditForm {...PROPS} rights="hand_on" />);
  expect(screen.getByLabelText("Assignee")).toBeInTheDocument();
  expect(screen.getByLabelText("Reviewer")).toBeInTheDocument();
  expect(screen.queryByLabelText("Title")).toBeNull();
  rerender(<TaskEditForm {...PROPS} rights="details" />);
  expect(screen.queryByLabelText("Assignee")).toBeNull();
  expect(screen.getByLabelText("Due (IST)")).toBeInTheDocument();
});

it("a blocker saved from an old page sends the version that page had", async () => {
  const row = {
    owner_id: "p1",
    next_action: "Call",
    review_on: null,
    severity: "medium",
    status: "open",
    updated_at: "v1",
  };
  const form = (current: typeof row) => (
    <BlockerEditForm id="k1" people={PROPS.people} current={current} />
  );
  const { rerender } = render(form(row));
  rerender(form({ ...row, status: "resolved", updated_at: "v2" }));
  expect(await submit("Save blocker")).toMatchObject({
    seen: "v1",
    status: "open",
  });
  fireEvent.click(screen.getByRole("button", { name: "Load the new values" }));
  expect(screen.getByLabelText("Status")).toHaveValue("resolved");
  expect(await submit("Save blocker")).toMatchObject({ seen: "v2" });
});

const START = {
  team: [{ id: "p1", label: "Jai" }],
  others: [{ id: "p2", label: "Isha" }],
  title: "Handoff from Social media",
  brief: "Three clips",
  due: "2027-03-01T18:30",
};

it("accepting a handoff asks for the person and the due time, with the words of its brief", async () => {
  render(<HandoffMoveForm id="h1" status="requested" start={START} />);
  expect(screen.getByLabelText("Who does it")).toHaveValue("");
  fireEvent.change(screen.getByLabelText("Who does it"), {
    target: { value: "p1" },
  });
  expect(await submit("Accept")).toMatchObject({
    id: "h1",
    to: "accepted",
    assignee_id: "p1",
    due: "2027-03-01T18:30",
    description: "Three clips",
  });
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Who does it")).toHaveValue("p1");
});

it("says that somebody else was faster, also when the form is gone", async () => {
  answer = (values) => ({ error: "It has a task already", values });
  const { rerender } = render(
    <HandoffTaskForm id="h1" start={START} made={false} />,
  );
  await submit("Make the task");
  await screen.findByRole("alert");
  rerender(<HandoffTaskForm id="h1" start={START} made />);
  expect(screen.getByRole("alert")).toHaveTextContent("It has a task already");
  expect(screen.queryByRole("button")).toBeNull();
});

it("for the Head of Sales: once handed in, the person and the due time stay for good (Q-50)", () => {
  render(<TaskEditForm {...PROPS} stays />);
  expect(screen.queryByLabelText("Assignee")).toBeNull();
  expect(screen.queryByLabelText("Due (IST)")).toBeNull();
  expect(screen.getByLabelText("Title")).toBeInTheDocument();
  expect(screen.getByText(/Give a new task instead\.$/)).toBeInTheDocument();
});
