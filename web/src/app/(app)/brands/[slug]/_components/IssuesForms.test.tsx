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
let answer: (values: Record<string, string>) => IssueFormState;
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
  { id: "p1", label: "Test One" },
  { id: "p2", label: "Test Two" },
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
    answer = () => ({ saved: true });
    const { rerender } = render(form(issue));
    fireEvent.click(screen.getByRole("button", { name: "Assign or edit" }));
    choose("Who answers", "p2");
    await submit("Save changes");
    await screen.findByText("Saved.");
    rerender(form({ ...issue, owner: { id: "p2", name: "Test Two" } }));
    expect(screen.getByLabelText("Who answers")).toHaveValue("p2");
    await submit("Save changes");
    expect(sent[1].owner_id).toBe("p2");
  });
});
