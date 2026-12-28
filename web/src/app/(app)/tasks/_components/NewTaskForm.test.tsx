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
