import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HandoverSection, Move } from "../_lib/model";
import { HandoverBoard } from "./HandoverBoard";

const handOver = vi.hoisted(() => vi.fn());
vi.mock("../actions", () => ({ handOver }));

const id = (n: number) =>
  `40900000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LONG = "W".repeat(200);
const sections: HandoverSection[] = [
  {
    kind: "brand",
    one: "brand",
    many: "brands",
    how: "set",
    total: 3,
    roles: ["account_manager"],
    who: "The Head of Sales names it.",
    records: [
      { id: id(3), label: "Demo Foods", detail: null, link: "/brands/demo" },
    ],
  },
  {
    kind: "task",
    one: "task",
    many: "tasks",
    how: "set",
    total: 2,
    roles: null,
    who: "The Team Lead reassigns a task.",
    records: [
      { id: id(1), label: "KG-1 Draft", detail: "due 02 Jan", link: null },
      { id: id(2), label: `KG-2 ${LONG}`, detail: null, link: null },
    ],
  },
  {
    kind: "leave",
    one: "leave request",
    many: "leave requests",
    how: "follow",
    total: 1,
    roles: null,
    who: "It goes to the new manager.",
    records: [{ id: id(5), label: "Jai T.", detail: null, link: null }],
  },
];
const receivers = [
  { id: id(90), name: "Ravi T.", role: "team_lead" as const },
  { id: id(91), name: "Meera T.", role: "account_manager" as const },
];
const board = (s = sections) => (
  <HandoverBoard
    person={{ id: id(9), name: "Asha T." }}
    sections={s}
    receivers={receivers}
  />
);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const fits = (moves: Move[], why?: string) => ({
  ok: true,
  kinds: [...new Set(moves.map((m) => m.kind))].map((kind) => ({
    kind,
    moved:
      why && kind === "task" ? 0 : moves.filter((m) => m.kind === kind).length,
    problems: why && kind === "task" ? [{ id: id(2), why }] : [],
  })),
});

beforeEach(() => {
  vi.clearAllMocks();
  handOver.mockImplementation(async ({ moves }: { moves: Move[] }) =>
    fits(moves),
  );
});
afterEach(cleanup);

const user = {
  click: async (element: HTMLElement) => {
    fireEvent.click(element);
  },
};
async function give(labels: RegExp[], to: string) {
  for (const label of labels)
    await user.click(screen.getByRole("checkbox", { name: label }));
  fireEvent.change(screen.getByLabelText("Give the ticked ones to"), {
    target: { value: receivers.find((r) => r.name === to)!.id },
  });
  await user.click(button(/^Set/));
}

describe("HandoverBoard", () => {
  it("names what it may name, counts the rest, and offers no tick for what follows", () => {
    render(board());
    const brands = screen.getByRole("region", { name: "Brands (3)" });
    expect(
      within(brands).getByText(/2 more that you cannot open/),
    ).toBeVisible();
    const leave = screen.getByRole("region", { name: "Leave requests (1)" });
    expect(within(leave).queryByRole("checkbox")).toBeNull();
    expect(
      within(brands).getByRole("link", { name: "Open Demo Foods" }),
    ).toHaveAttribute("href", "/brands/demo");
  });

  it("hands over only what was checked, as it was checked", async () => {
    render(board());
    await give([/KG-1/, /KG-2/], "Ravi T.");
    expect(button("Hand over")).toBeDisabled();
    await user.click(button("Check"));
    expect(
      await screen.findByRole("heading", {
        name: "Checked: all of it can move",
      }),
    ).toHaveFocus();
    expect(handOver).toHaveBeenLastCalledWith({
      person: id(9),
      moves: [
        { kind: "task", id: id(1), to: id(90) },
        { kind: "task", id: id(2), to: id(90) },
      ],
      check: true,
    });
    await waitFor(() => expect(button("Hand over")).toBeEnabled());
    // A change of the plan needs a new check.
    await user.click(button("Keep with Asha T.: KG-1 Draft"));
    expect(button("Hand over")).toBeDisabled();
    expect(screen.queryByText(/all of it can move/)).toBeNull();
    await user.click(button("Check"));
    await waitFor(() => expect(button("Hand over")).toBeEnabled());
    await user.click(button("Hand over"));
    expect(
      await screen.findByRole("heading", { name: "Handed over" }),
    ).toBeVisible();
    expect(handOver).toHaveBeenLastCalledWith({
      person: id(9),
      moves: [{ kind: "task", id: id(2), to: id(90) }],
      check: false,
    });
    expect(screen.queryByText("Goes to Ravi T.")).toBeNull();
  });

  it("shows why one cannot move beside it, and keeps the plan for it", async () => {
    handOver.mockImplementation(async ({ moves }: { moves: Move[] }) =>
      fits(moves, "Ravi T. reviews this task"),
    );
    render(board());
    await give([/KG-1/, /KG-2/], "Ravi T.");
    await user.click(button("Check"));
    expect(
      await screen.findByText(/none can move, because 1 task cannot/),
    ).toBeVisible();
    const row = document.querySelector(`[data-record="${id(2)}"]`)!;
    expect(row).toHaveTextContent("Ravi T. reviews this task.");
    expect(button("Hand over")).toBeDisabled();
    expect(screen.getAllByText("Goes to Ravi T.")).toHaveLength(2);
    // Another person for it: the old reason goes.
    await give([/KG-2/], "Meera T.");
    expect(row).not.toHaveTextContent("reviews this task");
  });

  it("says what the chosen person's role does not take", async () => {
    render(board());
    await give([/Demo Foods/, /KG-1/], "Ravi T.");
    expect(
      screen.getByText(
        "1 set. Not set, because Ravi T. is Team Lead: 1 brand.",
      ),
    ).toBeVisible();
    expect(screen.getAllByText(/^Goes to/)).toHaveLength(1);
  });

  it("a refresh that takes a record away takes it out of the plan", async () => {
    const { rerender } = render(board());
    await give([/KG-1/, /KG-2/], "Ravi T.");
    await user.click(button("Check"));
    await waitFor(() => expect(button("Hand over")).toBeEnabled());
    rerender(
      board(
        sections.map((s) =>
          s.kind === "task" ? { ...s, records: s.records.slice(1) } : s,
        ),
      ),
    );
    // Somebody else moved KG-1: the check was for another plan.
    expect(button("Hand over")).toBeDisabled();
    expect(screen.getByRole("list", { name: "The plan" })).toHaveTextContent(
      "Ravi T.: 1 task",
    );
  });

  it("an error keeps the plan and says nothing moved", async () => {
    handOver.mockResolvedValue({ ok: false, error: "Nothing was moved." });
    render(board());
    await give([/KG-1/], "Ravi T.");
    await user.click(button("Check"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Nothing was moved.",
    );
    expect(screen.getByText("Goes to Ravi T.")).toBeVisible();
  });

  it("each button has one name of its own", () => {
    render(board());
    expect(button("Tick all tasks")).toHaveAttribute("aria-label");
    const names = screen
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(new Set(names).size).toBe(names.length);
  });
});
