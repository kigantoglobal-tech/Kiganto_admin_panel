import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FormState } from "../actions";
import type { LineDraft, TimeChoices } from "../_lib/lines";
import { DailyUpdateForm, type DailyUpdateValues } from "./DailyUpdateForm";
import { WeeklySummaryForm } from "./WeeklySummaryForm";

const server = vi.hoisted(() => ({
  sent: [] as Record<string, string>[],
  answer: {} as object,
  lost: false,
}));
const action = vi.hoisted(() => async (_: object, data: FormData) => {
  server.sent.push(Object.fromEntries(data) as Record<string, string>);
  if (server.lost) throw new TypeError("Failed to fetch");
  return server.answer;
});
vi.mock("../actions", () => ({
  saveDailyUpdate: action,
  saveWeeklySummary: action,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/lib/connection", () => ({ checkSession: async () => "signed-in" }));

// Fictional records (G-13).
const T1 = "d0000000-0000-4000-8000-000000000001";
const T2 = "d0000000-0000-4000-8000-000000000002";
const T9 = "d0000000-0000-4000-8000-000000000009";
const B1 = "b0000000-0000-4000-8000-000000000001";
const choices: TimeChoices = {
  tasks: [
    {
      id: T1,
      key: "KG-1",
      title: "Captions",
      brand: "Demo Foods",
      moved: true,
    },
    { id: T2, key: "KG-2", title: "Reels", brand: null, moved: false },
  ],
  brands: [{ id: B1, name: "Demo Foods" }],
};
const values = (over: Partial<DailyUpdateValues> = {}): DailyUpdateValues => ({
  completed: "",
  in_progress: "",
  pending: "",
  blocker: "",
  no_blocker: false,
  next_step: "",
  dept: {},
  version: null,
  lines: [],
  ...over,
});
const daily = (initial: DailyUpdateValues, offered = choices) => (
  <DailyUpdateForm
    workDate="2027-01-04"
    initial={initial}
    submitted={false}
    deptFields={[]}
    choices={offered}
  />
);
const sentLines = () =>
  (JSON.parse(server.sent.at(-1)?.lines ?? "null") as LineDraft[]).map(
    ({ pick, hours }) => ({ pick, hours }),
  );
async function press(name: string, answer: FormState) {
  server.answer = answer;
  const before = server.sent.length;
  fireEvent.click(screen.getByRole("button", { name }));
  await waitFor(() => expect(server.sent).toHaveLength(before + 1));
  await waitFor(() =>
    expect(screen.getByRole("button", { name })).toBeEnabled(),
  );
}
const completed = () => screen.getByLabelText(/^Completed/);

beforeEach(() => {
  server.sent.length = 0;
  server.lost = false;
});
afterEach(cleanup);

describe("the time lines of my daily update", () => {
  it("adds a task I moved with one tap and puts the cursor in its hours", async () => {
    render(daily(values()));
    fireEvent.click(screen.getByRole("button", { name: "KG-1 · Captions" }));
    const hours = screen.getByLabelText("Hours of line 1");
    expect(hours).toHaveFocus();
    expect(
      screen.queryByRole("button", { name: "KG-1 · Captions" }),
    ).toBeNull();
    fireEvent.change(hours, { target: { value: "2.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Add a line" }));
    const second = screen.getByLabelText("Task or client of line 2");
    expect(second).toHaveFocus();
    fireEvent.change(second, { target: { value: `brand:${B1}` } });
    expect(screen.getByText("2.5 h in all")).toBeInTheDocument();
    await press("Keep as draft", { done: "draft", stored: { version: "v1" } });
    expect(sentLines()).toEqual([
      { pick: `task:${T1}`, hours: "2.5" },
      { pick: `brand:${B1}`, hours: "" },
    ]);
  });

  it("keeps lines and text after a refusal, and shows it at the line", async () => {
    render(daily(values()));
    fireEvent.change(completed(), { target: { value: "Words" } });
    fireEvent.click(screen.getByRole("button", { name: "Add a line" }));
    fireEvent.change(screen.getByLabelText("Task or client of line 1"), {
      target: { value: `task:${T2}` },
    });
    fireEvent.change(screen.getByLabelText("Hours of line 1"), {
      target: { value: "99" },
    });
    await press("Submit update", { fields: { "lines.new-1": "Too many." } });
    const hours = screen.getByLabelText("Hours of line 1");
    expect(hours).toHaveValue("99");
    expect(hours).toHaveAccessibleDescription("Too many.");
    expect(screen.getByLabelText("Task or client of line 1")).toHaveValue(
      `task:${T2}`,
    );
    expect(completed()).toHaveValue("Words");
    fireEvent.click(screen.getByRole("button", { name: "Take off line 1" }));
    expect(screen.getByRole("button", { name: "Add a line" })).toHaveFocus();
    await press("Submit update", { done: "submitted" });
    expect(sentLines()).toEqual([]);
  });

  it("still shows a stored line on something that is not offered any more", () => {
    const stored = {
      id: "l1",
      task_id: T9,
      brand_id: null,
      hours: 1,
      task_key: "KG-9",
      task_title: "Old work",
      brand_name: null,
    };
    render(daily(values({ version: "v1", lines: [stored] })));
    const select = screen.getByLabelText<HTMLSelectElement>(
      "Task or client of line 1",
    );
    expect(select.selectedOptions[0]).toHaveTextContent("KG-9 · Old work");
  });

  it("asks nothing of somebody with no tasks and no clients", async () => {
    render(daily(values(), { tasks: [], brands: [] }));
    expect(screen.queryByText(/Time per task/)).toBeNull();
    await press("Keep as draft", { done: "draft" });
    expect(sentLines()).toEqual([]);
  });
});

it("keeps the text and the lines when no answer comes", async () => {
  render(daily(values()));
  fireEvent.change(completed(), { target: { value: "Words" } });
  fireEvent.click(screen.getByRole("button", { name: "KG-1 · Captions" }));
  server.lost = true;
  await press("Keep as draft", {});
  expect(screen.getByRole("alert")).toHaveTextContent(
    "The server did not answer",
  );
  expect(completed()).toHaveValue("Words");
  expect(screen.getByLabelText("Task or client of line 1")).toHaveValue(
    `task:${T1}`,
  );
});

describe("a form that was open while the record changed", () => {
  it("daily update: an own save moves the version, another tab's does not", async () => {
    const { rerender } = render(daily(values({ version: "v1" })));
    fireEvent.change(completed(), { target: { value: "Mine" } });
    await press("Keep as draft", { done: "draft", stored: { version: "v2" } });
    rerender(daily(values({ version: "v2", completed: "Mine" })));
    expect(completed()).toHaveValue("Mine");
    expect(screen.queryByText(/This was changed/)).toBeNull();
    await press("Keep as draft", { error: "Changed", stale: true });
    expect(server.sent.map((sent) => sent.seen)).toEqual(["v1", "v2"]);

    rerender(daily(values({ version: "v3", completed: "Of the other tab" })));
    expect(completed()).toHaveValue("Mine");
    await press("Keep as draft", { error: "Changed", stale: true });
    expect(server.sent.at(-1)?.seen).toBe("v2");
    fireEvent.click(
      screen.getByRole("button", { name: "Load the new values" }),
    );
    expect(completed()).toHaveValue("Of the other tab");
    await press("Keep as draft", { done: "draft" });
    expect(server.sent.at(-1)?.seen).toBe("v3");
  });

  it("weekly summary: the same", async () => {
    const weekly = (version: string | null, milestones: string) => (
      <WeeklySummaryForm
        departmentId="d1"
        weekStart="2027-01-04"
        submitted={false}
        initial={{
          version,
          milestones,
          deliverables: "",
          client_issues: "",
          blockers: "",
          next_priorities: "",
          decisions_needed: "",
        }}
      />
    );
    const { rerender } = render(weekly(null, ""));
    const milestones = () => screen.getByLabelText(/^Milestones/);
    fireEvent.change(milestones(), { target: { value: "Mine" } });
    rerender(weekly("v1", "Of the stand-in"));
    await press("Keep as draft", { error: "Changed", stale: true });
    expect(server.sent[0]).toMatchObject({ seen: "", milestones: "Mine" });
    expect(milestones()).toHaveValue("Mine");
    const form = screen.getByRole("form", { name: "Weekly summary" });
    expect(within(form).getByRole("alert")).toHaveTextContent("Changed");
    fireEvent.click(
      screen.getByRole("button", { name: "Load the new values" }),
    );
    expect(milestones()).toHaveValue("Of the stand-in");
    await press("Keep as draft", { done: "draft" });
    expect(server.sent[1]).toMatchObject({ seen: "v1" });
  });
});
