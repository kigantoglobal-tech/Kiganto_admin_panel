import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IssueFormState } from "./IssuesActions";
import type { IssueRow } from "./IssuesModel";

// React resets a form after its action. The dropdowns must then show what was
// chosen (refused) or stored (saved), so the next save sends that.

const sent: Record<string, string>[] = [];
let answer: (
  values: Record<string, string>,
) => IssueFormState | Promise<IssueFormState>;
vi.mock("./IssuesActions", () => {
  const act = async (_previous: IssueFormState, data: FormData) => {
    const values = Object.fromEntries(data) as Record<string, string>;
    sent.push(values);
    return answer(values);
  };
  return { logIssue: act, editIssue: act, moveIssue: act };
});
vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: vi.fn(),
  editBlocker: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { IssueActions, IssueLogForm } from "./IssuesForms";

const refuse = (values: Record<string, string>) => ({
  error: "Refused",
  values,
});
const owners = [
  { id: "p1", label: "Test One", hasLogin: true },
  { id: "p2", label: "Test Two", hasLogin: true },
];
const departments = [
  { id: "d1", label: "SEO" },
  { id: "d2", label: "Social media" },
];
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function submit(button: string) {
  const before = sent.length;
  fireEvent.click(screen.getByRole("button", { name: button }));
  await waitFor(() => expect(sent).toHaveLength(before + 1));
}

beforeEach(() => {
  sent.length = 0;
  answer = refuse;
});
afterEach(cleanup);

it("logging: every dropdown keeps its choice after a refusal, and the second save sends it", async () => {
  render(
    <IssueLogForm
      brandId="b1"
      owners={owners}
      departments={departments}
      defaultOwner="p1"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Log an issue" }));
  choose("What the client asked or complained about", "Wrong price");
  choose("When the client raised it (IST)", "2027-01-04T10:00");
  const chosen = {
    severity: "critical",
    channel: "call",
    owner_id: "p2",
    department_id: "d2",
  };
  choose("Severity", chosen.severity);
  choose("How it came in (optional)", chosen.channel);
  choose("Who answers", chosen.owner_id);
  choose("Department responsible (optional)", chosen.department_id);
  await submit("Save issue");
  await screen.findByText("Refused");
  await screen.findByRole("button", { name: "Save issue" });
  await submit("Save issue");
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[1]).toMatchObject({ ...chosen, summary: "Wrong price" });
});

it("logging: one save at a time", async () => {
  let finish: (state: IssueFormState) => void = () => {};
  answer = () => new Promise((resolve) => (finish = resolve));
  render(
    <IssueLogForm
      brandId="b1"
      owners={owners}
      departments={departments}
      defaultOwner="p1"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Log an issue" }));
  choose("What the client asked or complained about", "Wrong price");
  await submit("Save issue");
  const saving = await screen.findByRole("button", { name: "Saving" });
  expect(saving).toBeDisabled();
  fireEvent.click(saving);
  finish({ error: "Refused" });
  expect(
    await screen.findByRole("button", { name: "Save issue" }),
  ).toBeEnabled();
  expect(sent).toHaveLength(1);
});

it("closing the form keeps what was typed; a save empties it", async () => {
  render(
    <IssueLogForm
      brandId="b1"
      owners={owners}
      departments={departments}
      defaultOwner="p1"
    />,
  );
  const summary = () =>
    screen.getByLabelText("What the client asked or complained about");
  fireEvent.click(screen.getByRole("button", { name: "Log an issue" }));
  choose("What the client asked or complained about", "Wrong price");
  choose("Severity", "critical");
  fireEvent.click(screen.getByRole("button", { name: "Close the form" }));
  expect(screen.queryByRole("form")).toBeNull();
  expect(summary()).not.toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Log an issue" }));
  expect(summary()).toBeVisible();
  expect(summary()).toHaveValue("Wrong price");
  expect(screen.getByLabelText("Severity")).toHaveValue("critical");
  answer = () => ({ saved: true });
  await submit("Save issue");
  await screen.findByText("Saved.");
  fireEvent.click(screen.getByRole("button", { name: "Log an issue" }));
  expect(summary()).toHaveValue("");
});

describe("editing", () => {
  const issue: IssueRow = {
    id: "i1",
    summary: "Wrong price",
    channel: null,
    severity: "high",
    status: "open",
    raised_on: "2026-01-05T04:30:00Z",
    due_at: "2026-01-05T08:30:00Z",
    responded_at: null,
    resolved_at: null,
    reopened_at: null,
    earlier_rounds: [],
    owner: { id: "p1", name: "Test One" },
    department: null,
    updated_at: "2026-01-05T04:30:00.123456+00:00",
  };
  const form = (row: IssueRow) => (
    <IssueActions issue={row} owners={owners} departments={departments} />
  );

  it("keeps the choices after a refusal", async () => {
    render(form(issue));
    fireEvent.click(screen.getByRole("button", { name: "Assign or edit" }));
    choose("Who answers", "p2");
    choose("Severity", "low");
    await submit("Save changes");
    await screen.findByText("Refused");
    await screen.findByRole("button", { name: "Save changes" });
    await submit("Save changes");
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[1]).toMatchObject({ owner_id: "p2", severity: "low" });
  });

  it("shows and sends what is stored after a save", async () => {
    answer = () => ({ saved: true, updated_at: "B" });
    const { rerender } = render(form(issue));
    fireEvent.click(screen.getByRole("button", { name: "Assign or edit" }));
    choose("Who answers", "p2");
    await submit("Save changes");
    await screen.findByText("Saved.");
    const mine = { id: "p2", name: "Test Two" };
    rerender(form({ ...issue, owner: mine, updated_at: "B" }));
    expect(screen.getByLabelText("Who answers")).toHaveValue("p2");
    // My own save moves the version on; someone else's after it does not.
    rerender(form({ ...issue, summary: "Theirs", updated_at: "C" }));
    choose("Severity", "low");
    await submit("Save changes");
    expect(sent[1]).toMatchObject({
      owner_id: "p2",
      severity: "low",
      summary: "Wrong price",
      updated_at: "B",
    });
  });

  it("sends the version it shows; refused values keep the version they were typed on", async () => {
    const { rerender } = render(form(issue));
    fireEvent.click(screen.getByRole("button", { name: "Assign or edit" }));
    await submit("Save changes");
    await screen.findByText("Refused");
    const later = "2026-01-05T06:00:00.000001+00:00";
    rerender(form({ ...issue, updated_at: later }));
    await submit("Save changes");
    expect(sent.map((s) => s.updated_at)).toEqual([
      issue.updated_at,
      issue.updated_at,
    ]);
    cleanup();
    render(form({ ...issue, updated_at: later }));
    fireEvent.click(screen.getByRole("button", { name: "Assign or edit" }));
    await submit("Save changes");
    expect(sent[2].updated_at).toBe(later);
  });

  it("after someone else's change and a refresh, the open form still saves only on the version it was filled from", async () => {
    const owner = { id: "p2", name: "Test Two" };
    const theirs = { ...issue, summary: "Theirs", owner, updated_at: "B" };
    const cases: [string, () => void, Record<string, string>][] = [
      [
        "only another field",
        () => choose("Severity", "low"),
        { severity: "low", summary: "Wrong price", owner_id: "p1" },
      ],
      [
        "my own text",
        () => choose("What the client asked or complained about", "Mine"),
        { summary: "Mine" },
      ],
      [
        "both picked an owner",
        () => choose("Who answers", "p3"),
        { owner_id: "p3" },
      ],
    ];
    for (const [name, change, expected] of cases) {
      const three = [...owners, { id: "p3", label: "Three", hasLogin: true }];
      const view = (row: IssueRow) => (
        <IssueActions issue={row} owners={three} departments={departments} />
      );
      const { rerender } = render(view(issue));
      fireEvent.click(screen.getByRole("button", { name: "Assign or edit" }));
      change();
      rerender(view(theirs));
      await submit("Save changes");
      expect(sent.at(-1), name).toMatchObject({
        ...expected,
        updated_at: issue.updated_at,
      });
      cleanup();
    }
  });

  it("a move is saved only from the status the person saw when they opened it", async () => {
    const { rerender } = render(form(issue));
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    rerender(
      form({
        ...issue,
        status: "responded",
        responded_at: "2026-01-05T06:00:00Z",
      }),
    );
    screen.getByLabelText("When the client was answered (IST)");
    await submit("Confirm: resolve");
    expect(sent[0].from).toBe("open");
  });

  it("says what reopening does to the time to answer, and when a severity is final", () => {
    render(form({ ...issue, status: "cancelled" }));
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    screen.getByText(/^The issue goes back to open with the time to answer it/);
    cleanup();
    render(form({ ...issue, status: "resolved" }));
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    screen.getByText(/the time to answer starts again now/);
    cleanup();
    render(form(issue));
    fireEvent.click(screen.getByRole("button", { name: "Assign or edit" }));
    expect(screen.getByLabelText("Severity")).toHaveAccessibleDescription(
      "Changing it moves the time to answer. Once that time has passed, it cannot be set lower.",
    );
  });

  it.each([
    ["Mark answered", "Confirm: mark answered"],
    ["Assign or edit", "Save changes"],
  ])("%s: one save at a time", async (panel, button) => {
    let finish: (state: IssueFormState) => void = () => {};
    answer = () => new Promise((resolve) => (finish = resolve));
    render(form(issue));
    fireEvent.click(screen.getByRole("button", { name: panel }));
    await submit(button);
    const saving = await screen.findByRole("button", { name: "Saving" });
    expect(saving).toBeDisabled();
    fireEvent.click(saving);
    finish({ error: "Refused" });
    expect(await screen.findByRole("button", { name: button })).toBeEnabled();
    expect(sent).toHaveLength(1);
  });
});
