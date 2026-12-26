import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BrandFormState } from "@/app/(app)/brands/actions";

const sent: Record<string, string>[] = [];
let answer: (values: Record<string, string>) => unknown;
vi.mock("../actions", () => {
  const act = async (_previous: BrandFormState, data: FormData) => {
    const values = Object.fromEntries(data) as Record<string, string>;
    sent.push(values);
    return answer(values);
  };
  return { linkTaskToSowLine: act, createTask: act };
});
vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: vi.fn(),
  editBlocker: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { NewTaskForm } from "./NewTaskForm";
import { TaskSowLine } from "./TaskSowLine";

const LINES = [
  { id: "l1", brandId: "b1", label: "Reels" },
  { id: "l2", brandId: "b1", label: "Statics" },
  { id: "l3", brandId: "b2", label: "Shoots" },
];
const line = () => screen.getByLabelText("SOW line it delivers");
async function submit(button: string) {
  const before = sent.length;
  fireEvent.click(screen.getByRole("button", { name: button }));
  await waitFor(() => expect(sent).toHaveLength(before + 1));
}

beforeEach(() => {
  sent.length = 0;
  answer = (values) => ({ error: "Refused", values });
});
afterEach(cleanup);

it("an open form does not overwrite a line someone else chose", async () => {
  const { rerender } = render(
    <TaskSowLine task={{ id: "t1", sow_item_id: null }} lines={LINES} />,
  );
  rerender(
    <TaskSowLine task={{ id: "t1", sow_item_id: "l2" }} lines={LINES} />,
  );
  fireEvent.change(line(), { target: { value: "l1" } });
  await submit("Save SOW line");
  expect(sent[0]).toEqual({ task_id: "t1", seen: "", sow_item_id: "l1" });
  await waitFor(() => expect(line()).toHaveValue("l1"));
  fireEvent.click(screen.getByRole("button", { name: "Load the new values" }));
  expect(line()).toHaveValue("l2");
  await submit("Save SOW line");
  expect(sent[1]).toMatchObject({ seen: "l2", sow_item_id: "l2" });
});

it("keeps a line that is no longer offered", () => {
  render(<TaskSowLine task={{ id: "t1", sow_item_id: "old" }} lines={LINES} />);
  expect(line()).toHaveValue("old");
});

it("a new task offers the lines of the chosen brand only", async () => {
  render(
    <NewTaskForm
      options={{
        departments: [{ id: "d1", label: "Social media" }],
        people: [{ id: "p1", label: "Test One" }],
        brands: [
          { id: "b1", label: "Demo Foods" },
          { id: "b2", label: "Test Threads" },
          { id: "b3", label: "Mock Motors" },
        ],
      }}
      sowLines={LINES}
      meId="p1"
      defaultDue="2027-01-04T18:30"
      defaultDepartment="d1"
    />,
  );
  // Made anew after a save (FormSelect), so it is looked up each time.
  const brand = () => screen.getByLabelText("Brand");
  expect(screen.queryByLabelText("SOW line it delivers")).toBeNull();
  fireEvent.change(brand(), { target: { value: "b1" } });
  fireEvent.change(line(), { target: { value: "l2" } });
  await submit("Create task");
  expect(sent[0]).toMatchObject({ brand_id: "b1", sow_item_id: "l2" });
  // Refused: the choice is still there for the next try.
  await screen.findByText("Refused");
  expect(line()).toHaveValue("l2");
  fireEvent.change(brand(), { target: { value: "b2" } });
  expect(line()).toHaveValue("");
  expect(screen.queryByRole("option", { name: "Statics" })).toBeNull();
  fireEvent.change(brand(), { target: { value: "b3" } });
  expect(screen.queryByLabelText("SOW line it delivers")).toBeNull();
});

it("a new task says when the lines could not be loaded, once a brand is chosen", () => {
  render(
    <NewTaskForm
      options={{
        departments: [],
        people: [],
        brands: [{ id: "b1", label: "Demo Foods" }],
      }}
      sowLines={null}
      meId="p1"
      defaultDue="2027-01-04T18:30"
      defaultDepartment={null}
    />,
  );
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.change(screen.getByLabelText("Brand"), { target: { value: "b1" } });
  expect(screen.getByRole("status")).toHaveTextContent(
    "The SOW lines could not be loaded.",
  );
});
