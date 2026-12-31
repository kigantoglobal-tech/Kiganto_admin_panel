import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => [] as Record<string, string>[]);
vi.mock("../actions", () => ({
  createTask: async (_previous: object, data: FormData) => {
    const values = Object.fromEntries(data) as Record<string, string>;
    sent.push(values);
    return { error: "Refused", values };
  },
}));

import { FROM_LIST } from "../_lib/schema";
import { NewTaskForm } from "./NewTaskForm";

afterEach(cleanup);

const LIST = [{ id: "one", label: "One" }];
const PROPS = {
  options: { departments: LIST, brands: LIST, people: LIST },
  projects: [{ id: "p1", label: "Project", brandId: null }],
  meId: "one",
  defaultDue: "2027-01-04T19:30",
  defaultDepartment: "one",
};

it("above the list: the other fields wait behind More fields, and nothing typed is lost", async () => {
  render(<NewTaskForm {...PROPS} short cancelHref="/tasks" />);
  const more = screen.getByRole("button", { name: "More fields" });
  const outcome = screen.getByLabelText("Expected outcome");
  const box = outcome.closest(".hidden, .contents");
  expect(more).toHaveAttribute("aria-expanded", "false");
  expect(box).toHaveClass("hidden");
  fireEvent.click(more);
  expect(box).toHaveClass("contents");
  fireEvent.change(outcome, { target: { value: "Twelve captions" } });
  fireEvent.change(screen.getByLabelText("Title (required)"), {
    target: { value: "Write" },
  });
  fireEvent.click(more);
  expect(box).toHaveClass("hidden");
  fireEvent.click(screen.getByRole("button", { name: "Create task" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({
    [FROM_LIST]: "1",
    title: "Write",
    description: "Twelve captions",
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("Refused");
  expect(screen.getByLabelText("Title (required)")).toHaveValue("Write");
});

it("on its own page every field stands there", () => {
  const { container } = render(<NewTaskForm {...PROPS} />);
  expect(screen.queryByRole("button", { name: "More fields" })).toBeNull();
  expect(
    screen.getByLabelText("Expected outcome").closest(".hidden"),
  ).toBeNull();
  expect(container.querySelector(`[name=${FROM_LIST}]`)).toBeNull();
});

const TEAM = {
  ...PROPS.options,
  departments: [
    { id: "sales", label: "Sales", unitId: "shared" },
    { id: "seo", label: "SEO", unitId: "agency" },
    { id: "ads", label: "Performance ads", unitId: "agency" },
  ],
  people: [
    { id: "one", label: "Rohan S.", departmentId: "sales" },
    { id: "lost", label: "Nobody T.", departmentId: null, unitId: "agency" },
    ...Array.from({ length: 10 }, (_, n) => ({
      id: `p${n}`,
      label: `Person ${n}`,
      departmentId: "seo",
    })),
  ],
};
const assignee = () =>
  screen.getByLabelText<HTMLSelectElement>("Assignee (required)");
const inList = () => [...assignee().options].map((option) => option.text);

it("finds a person by name or department, and never changes who is chosen", () => {
  render(<NewTaskForm {...PROPS} options={TEAM} />);
  const find = screen.getByLabelText("Find by name or department");
  expect(screen.getByRole("group", { name: "SEO" })).toBeInTheDocument();
  fireEvent.change(assignee(), { target: { value: "p3" } });
  fireEvent.change(find, { target: { value: "rohan" } });
  expect(inList()).toEqual(["Choose a person", "Rohan S. (me)", "Person 3"]);
  expect(assignee()).toHaveValue("p3");
  expect(screen.getByText("1 person in the list below.")).toBeInTheDocument();
  fireEvent.change(find, { target: { value: "seo" } });
  expect(inList()).toHaveLength(11);
  fireEvent.change(find, { target: { value: "xyz" } });
  expect(
    screen.getByText("Nobody has this in their name or department."),
  ).toBeInTheDocument();
  expect(assignee()).toHaveValue("p3");
  // Enter looks, and sends nothing.
  expect(fireEvent.keyDown(find, { key: "Enter" })).toBe(false);
});

it("for the Head of Sales the department follows the person, and stays after a refusal (Q-50)", async () => {
  sent.length = 0;
  render(
    <NewTaskForm
      {...PROPS}
      options={TEAM}
      defaultDepartment="sales"
      departmentFollows
    />,
  );
  const department = () => screen.getByLabelText("Department (required)");
  fireEvent.change(assignee(), { target: { value: "p3" } });
  expect(department()).toHaveValue("seo");
  // Somebody without a department: nothing is chosen for them, and it says what fits.
  fireEvent.change(assignee(), { target: { value: "lost" } });
  expect(department()).toHaveValue("");
  const hint =
    "Nobody T. has no department. Choose one of: SEO, Performance ads.";
  expect(screen.getByText(hint)).toBeInTheDocument();
  fireEvent.change(assignee(), { target: { value: "p3" } });
  expect(screen.queryByText(hint)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Create task" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({ assignee_id: "p3", department_id: "seo" });
  expect(await screen.findByRole("alert")).toHaveTextContent("Refused");
  expect(assignee()).toHaveValue("p3");
  expect(department()).toHaveValue("seo");
  cleanup();
  // For everybody else it does not.
  render(<NewTaskForm {...PROPS} options={TEAM} defaultDepartment="sales" />);
  fireEvent.change(assignee(), { target: { value: "p3" } });
  expect(department()).toHaveValue("sales");
});
