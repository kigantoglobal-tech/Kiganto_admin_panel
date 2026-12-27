import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DecisionRaiseForm } from "@/app/(app)/decisions/_components/DecisionForms";
import {
  BlockerEditForm,
  BlockerRaiseForm,
} from "@/app/(app)/tasks/_components/BlockerForms";
import {
  HandoffMoveForm,
  HandoffRequestForm,
} from "@/app/(app)/tasks/_components/HandoffForms";
import { NewTaskForm } from "@/app/(app)/tasks/_components/NewTaskForm";
import { DailyUpdateForm } from "@/app/(app)/updates/_components/DailyUpdateForm";

// React resets a form after its action. Everything a person chose must still
// be there after a refused save, and be sent again by the next one: what is
// compared here is what the action receives, not only what shows.

type Values = Record<string, string>;
const server = vi.hoisted(() => ({
  sent: [] as Record<string, string>[],
  answer: (values: Record<string, string>): object => ({ values }),
}));
const action = vi.hoisted(() => async (_previous: object, data: FormData) => {
  const values = Object.fromEntries(data) as Record<string, string>;
  server.sent.push(values);
  return server.answer(values);
});
vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: action,
  editBlocker: action,
}));
vi.mock("@/app/(app)/handoffs/actions", () => ({
  requestHandoff: action,
  moveHandoff: action,
  makeHandoffTask: action,
}));
vi.mock("@/app/(app)/decisions/actions", () => ({
  raiseDecision: action,
  decideDecision: action,
}));
vi.mock("@/app/(app)/tasks/actions", () => ({ createTask: action }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/app/(app)/updates/actions", () => ({ saveDailyUpdate: action }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const refuse = (values: Values) => ({ error: "Refused", values });
const LIST = [
  { id: "one", label: "One" },
  { id: "two", label: "Two" },
  { id: "three", label: "Three" },
];

const form = () => document.querySelector("form") as HTMLFormElement;
const controls = <T extends Element>(selector: string) => [
  ...form().querySelectorAll<T>(selector),
];
const selects = () => controls<HTMLSelectElement>("select");

/** Fills the text and dates, so the browser's own checks let the form go. */
function fillText() {
  for (const field of controls<HTMLInputElement | HTMLTextAreaElement>(
    "input:not([type=hidden], [type=checkbox]), textarea",
  ))
    fireEvent.change(field, {
      target: {
        value:
          field.type === "date"
            ? "2027-01-05"
            : field.type === "datetime-local"
              ? "2027-01-05T10:00"
              : "Words",
      },
    });
}

/** Chooses, in every dropdown, an option other than the one it shows. */
function chooseOthers(from: "first" | "last") {
  for (const select of selects()) {
    const options = [...select.options].map((o) => o.value).filter(Boolean);
    if (from === "last") options.reverse();
    const value = options.find((o) => o !== select.value) as string;
    fireEvent.change(select, { target: { value } });
  }
  return Object.fromEntries(selects().map((s) => [s.name, s.value]));
}

async function submit(button: string) {
  const before = server.sent.length;
  fireEvent.click(screen.getByRole("button", { name: button }));
  await waitFor(() => expect(server.sent).toHaveLength(before + 1));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: button })).toBeEnabled(),
  );
  return server.sent[before];
}

beforeEach(() => {
  server.sent.length = 0;
  server.answer = refuse;
});
afterEach(cleanup);

const current = {
  owner_id: "one",
  next_action: null,
  review_on: null,
  severity: "medium",
  status: "open",
  updated_at: "v1",
};
const FORMS: [string, number, string, ReactElement][] = [
  [
    "new task",
    6,
    "Create task",
    <NewTaskForm
      key="f"
      options={{ departments: LIST, brands: LIST, people: LIST }}
      meId="one"
      defaultDue="2027-01-04T18:00"
      defaultDepartment="one"
    />,
  ],
  [
    "raise a blocker",
    3,
    "Raise blocker",
    <BlockerRaiseForm key="f" tasks={LIST} people={LIST} defaultTask="one" />,
  ],
  [
    "manage a blocker",
    3,
    "Save blocker",
    <BlockerEditForm key="f" id="b1" people={LIST} current={current} />,
  ],
  [
    "request a handoff",
    3,
    "Request handoff",
    <HandoffRequestForm
      key="f"
      departments={LIST}
      brands={LIST}
      defaultFrom="one"
    />,
  ],
  [
    "raise a decision",
    2,
    "Raise decision",
    <DecisionRaiseForm key="f" deciders={LIST} brands={LIST} />,
  ],
];

describe("after a refused save", () => {
  it.each(FORMS)(
    "%s: all %i dropdowns are sent again as chosen",
    async (_name, count, button, element) => {
      render(element);
      expect(selects()).toHaveLength(count);
      fillText();
      const chosen = chooseOthers("last");
      const first = await submit(button);
      expect(first).toMatchObject(chosen);
      expect(await submit(button)).toEqual(first);
      // Another choice, refused again, is kept too.
      const other = chooseOthers("first");
      expect(other).not.toEqual(chosen);
      const third = await submit(button);
      expect(third).toMatchObject(other);
      expect(await submit(button)).toEqual(third);
    },
  );

  it("close a handoff: the tick stays, and so does taking it away", async () => {
    render(<HandoffMoveForm id="h1" status="accepted" />);
    const box = () => screen.getByRole("checkbox");
    fireEvent.click(box());
    expect((await submit("Mark done")).notes_complete).toBe("on");
    expect(box()).toBeChecked();
    expect((await submit("Mark done")).notes_complete).toBe("on");
    fireEvent.click(box());
    expect(await submit("Mark done")).not.toHaveProperty("notes_complete");
    expect(await submit("Mark done")).not.toHaveProperty("notes_complete");
  });

  it.each([false, true])(
    "daily update that starts with No blocker %s: the tick stays as it was left",
    async (start) => {
      render(
        <DailyUpdateForm
          workDate="2027-01-04"
          initial={{
            completed: "",
            in_progress: "",
            pending: "",
            blocker: "",
            no_blocker: start,
            next_step: "",
            dept: {},
            version: null,
            lines: [],
          }}
          submitted={false}
          deptFields={[]}
          choices={{ tasks: [], brands: [] }}
        />,
      );
      const box = () => screen.getByRole("checkbox", { name: "No blocker" });
      const check = async (on: boolean) => {
        const sent = await submit("Submit update");
        expect(sent.no_blocker).toBe(on ? "on" : undefined);
        expect((box() as HTMLInputElement).checked).toBe(on);
        expect(
          (screen.getByLabelText("Blocker") as HTMLTextAreaElement).disabled,
        ).toBe(on);
      };
      fireEvent.click(box());
      await check(!start);
      await check(!start);
      fireEvent.click(box());
      await check(start);
      await check(start);
    },
  );
});

describe("after a successful save", () => {
  it("the blocker form shows, and sends again, what was saved", async () => {
    server.answer = ({ owner_id, severity, status }) => ({
      saved: true,
      stored: { owner_id, severity, status, updated_at: "v2" },
    });
    render(<BlockerEditForm id="b1" people={LIST} current={current} />);
    const chosen = chooseOthers("last");
    expect(await submit("Save blocker")).toMatchObject(chosen);
    await screen.findByText("Saved.");
    expect(await submit("Save blocker")).toMatchObject(chosen);
  });

  it("the daily update keeps the stored tick once the page is fresh", async () => {
    const daily = (no_blocker: boolean) => (
      <DailyUpdateForm
        workDate="2027-01-04"
        initial={{
          completed: "",
          in_progress: "",
          pending: "",
          blocker: "",
          no_blocker,
          next_step: "",
          dept: {},
          version: null,
          lines: [],
        }}
        submitted={false}
        deptFields={[]}
        choices={{ tasks: [], brands: [] }}
      />
    );
    server.answer = () => ({ done: "draft" });
    const { rerender } = render(daily(false));
    fireEvent.click(screen.getByRole("checkbox", { name: "No blocker" }));
    await submit("Keep as draft");
    rerender(daily(true));
    expect(screen.getByRole("checkbox", { name: "No blocker" })).toBeChecked();
    expect((await submit("Keep as draft")).no_blocker).toBe("on");
  });

  it("a form that starts again shows its normal start", async () => {
    render(<BlockerRaiseForm tasks={LIST} people={LIST} defaultTask="one" />);
    fillText();
    chooseOthers("last");
    await submit("Raise blocker");
    server.answer = () => ({ saved: true });
    await submit("Raise blocker");
    await screen.findByText("Saved.");
    expect(selects().map((s) => s.value)).toEqual(["one", "", "medium"]);
  });
});
