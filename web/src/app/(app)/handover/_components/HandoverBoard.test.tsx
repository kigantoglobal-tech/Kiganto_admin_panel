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
      before: [],
      last: true,
    });
    await waitFor(() => expect(button("Hand over")).toBeEnabled());
    // A change of the plan needs a new check.
    await user.click(button("Take back KG-1 Draft"));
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
      before: [],
      last: true,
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

  it("more than one part: says how far it is, and after a timeout what moved and what did not", async () => {
    const many = [
      {
        ...sections[1]!,
        total: 60,
        records: Array.from({ length: 60 }, (_, n) => ({
          id: id(100 + n),
          label: `KG-${n}`,
          detail: null,
          link: null,
        })),
      },
    ];
    render(board(many));
    await user.click(button("Tick all tasks"));
    await give([], "Ravi T.");
    let release = () => {};
    handOver.mockImplementation(async ({ moves }: { moves: Move[] }) => {
      if (moves.length < 25) return fits(moves);
      await new Promise<void>((done) => (release = done));
      return fits(moves);
    });
    await user.click(button("Check"));
    expect(await screen.findByText("Checked 0 of 60")).toBeVisible();
    release();
    await waitFor(() => expect(handOver).toHaveBeenCalledTimes(2));
    release();
    await waitFor(() => expect(button("Hand over")).toBeEnabled());
    expect(screen.getByText("60 tasks: can move.")).toBeVisible();

    let sent = 0;
    handOver.mockImplementation(async ({ moves }: { moves: Move[] }) =>
      ++sent === 1
        ? fits(moves)
        : { ok: false, slow: true, error: "It took too long." },
    );
    await user.click(button("Hand over"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "It takes too long right now. Choose fewer, or try again later. 25 of 60 were handed over: 25 tasks. The others are where they were.",
    );
    // What moved is out of the plan, the rest stays in it.
    expect(screen.getAllByText("Goes to Ravi T.")).toHaveLength(35);
  });

  it("does not call the rest of a long list closed", () => {
    render(
      board([
        {
          ...sections[1]!,
          total: 2001,
          records: Array.from({ length: 300 }, (_, n) => ({
            id: id(100 + n),
            label: `KG-${n}`,
            detail: null,
            link: null,
          })),
        },
      ]),
    );
    expect(
      screen.getByText(
        "The first 300 are shown. Hand these over and the next ones appear.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/cannot open/)).toBeNull();
  });

  it("says that the chosen person is on leave, and ends a sentence once", async () => {
    render(
      <HandoverBoard
        person={{ id: id(9), name: "Asha T." }}
        sections={sections}
        receivers={[{ ...receivers[0]!, awayUntil: "2055-01-31" }]}
      />,
    );
    expect(
      screen.getByRole("option", { name: /on leave until .*2055/ }),
    ).toBeInTheDocument();
    handOver.mockImplementation(async ({ moves }: { moves: Move[] }) =>
      fits(moves, "The Team Lead moves it."),
    );
    await give([/KG-2/], "Ravi T.");
    expect(screen.getByText(/this would wait until then/)).toBeVisible();
    await user.click(button("Check"));
    expect(await screen.findByText("The Team Lead moves it.")).toBeVisible();
  });

  it("a button's name begins with the words on it (WCAG 2.5.3)", async () => {
    render(board());
    await give([/KG-1/], "Ravi T.");
    for (const element of [
      ...screen.getAllByRole("button"),
      ...screen.getAllByRole("link"),
    ]) {
      const label = element.getAttribute("aria-label");
      if (label) expect(label.startsWith(element.textContent!)).toBe(true);
    }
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
