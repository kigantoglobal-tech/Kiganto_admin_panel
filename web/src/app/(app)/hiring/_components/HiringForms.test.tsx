import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BookInterviewForm } from "./BookInterviewForm";
import {
  AddCandidateForm,
  DecideForm,
  EditCandidateForm,
  MoveCandidateForm,
  RequisitionStatusForm,
} from "./HiringForms";

const actions = vi.hoisted(() => ({
  addCandidate: vi.fn(),
  askInterview: vi.fn(),
  bookInterview: vi.fn(),
  cancelInterview: vi.fn(),
  decideRequisition: vi.fn(),
  dropInterview: vi.fn(),
  moveCandidate: vi.fn(),
  moveRequisition: vi.fn(),
  raiseRequisition: vi.fn(),
  saveCandidate: vi.fn(),
  saveRequisition: vi.fn(),
  sendFeedback: vi.fn(),
}));
vi.mock("../actions", () => actions);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const ID = "40700000-0000-4000-8000-000000000001";
const typed = (data: FormData) =>
  Object.fromEntries(
    [...data.entries()].filter(([name]) => !name.startsWith("$")),
  ) as Record<string, string>;
const lastSent = (fn: ReturnType<typeof vi.fn>) =>
  typed(fn.mock.calls.at(-1)?.[1] as FormData);
const refuse = async (_: unknown, data: FormData) => ({
  error: "Refused.",
  values: typed(data),
});

describe("the decision", () => {
  it("sends the version the person read, also after a newer one arrives under the open form", async () => {
    actions.decideRequisition.mockImplementation(refuse);
    const { rerender } = render(
      <DecideForm id={ID} version="v1" about="Editor" />,
    );
    fireEvent.change(screen.getByLabelText("Note (needed to decline)"), {
      target: { value: "Too soon" },
    });
    rerender(<DecideForm id={ID} version="v2" about="Editor" />);
    expect(screen.getByText(/changed after the fields here/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Approve, Editor" }));
    await screen.findByText("Refused.");
    expect(lastSent(actions.decideRequisition)).toEqual({
      id: ID,
      version: "v1",
      to: "approve",
      note: "Too soon",
    });
    expect(screen.getByLabelText("Note (needed to decline)")).toHaveValue(
      "Too soon",
    );
    // Loaded on purpose: then the newer version counts.
    fireEvent.click(
      screen.getByRole("button", { name: "Load the new values" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Decline, Editor" }));
    await waitFor(() =>
      expect(actions.decideRequisition).toHaveBeenCalledTimes(2),
    );
    expect(lastSent(actions.decideRequisition).version).toBe("v2");
  });
  it("buttons carry their whole name in one aria-label", () => {
    render(
      <>
        <DecideForm id={ID} version="v1" about="Editor" />
        <RequisitionStatusForm id={ID} status="open" about="Editor" />
      </>,
    );
    expect(
      screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")),
    ).toEqual([
      "Approve, Editor",
      "Decline, Editor",
      "Mark filled, Editor",
      "Put on hold, Editor",
      "Cancel, Editor",
    ]);
  });
});

describe("a candidate", () => {
  const current = {
    name: "Asha",
    email: "asha@example.test",
    source: "LinkedIn",
    owner_id: null,
    consent_on: null,
  };
  it("an open form keeps what it was filled from when newer details arrive", async () => {
    actions.saveCandidate.mockImplementation(refuse);
    const { rerender } = render(
      <EditCandidateForm id={ID} current={current} recruiters={[]} />,
    );
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Asha Rao" },
    });
    rerender(
      <EditCandidateForm
        id={ID}
        current={{ ...current, source: "Event" }}
        recruiters={[]}
      />,
    );
    expect(screen.getByLabelText("Name")).toHaveValue("Asha Rao");
    fireEvent.click(screen.getByRole("button", { name: "Save the details" }));
    await screen.findByText("Refused.");
    expect(JSON.parse(lastSent(actions.saveCandidate).was ?? "")).toEqual(
      current,
    );
  });
  it("tells the Team Lead that the email is not shown again", () => {
    render(
      <AddCandidateForm
        requisitionId={ID}
        recruiters={[]}
        me={null}
        hidesEmail
      />,
    );
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(
      "Talent and HR read it. You will not see it again here.",
    );
  });
  it("asks for a reason and a day only where the step needs them, and keeps both after a refusal", async () => {
    actions.moveCandidate.mockImplementation(refuse);
    render(
      <MoveCandidateForm
        id={ID}
        stage="offer"
        moves={["accepted", "interview", "withdrawn"]}
      />,
    );
    expect(screen.getByRole("button", { name: "Move" })).toBeDisabled();
    const step = screen.getByLabelText("Move to");
    fireEvent.change(step, { target: { value: "withdrawn" } });
    expect(screen.getByLabelText("Why")).toBeRequired();
    expect(screen.queryByLabelText("Joins on")).toBeNull();
    fireEvent.change(step, { target: { value: "accepted" } });
    expect(screen.getByLabelText("Note (optional)")).not.toBeRequired();
    fireEvent.change(screen.getByLabelText("Joins on"), {
      target: { value: "2027-01-18" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    await screen.findByText("Refused.");
    expect(lastSent(actions.moveCandidate)).toEqual({
      id: ID,
      version: "offer",
      to: "accepted",
      day: "2027-01-18",
      note: "",
    });
    await waitFor(() =>
      expect(screen.getByLabelText("Move to")).toHaveValue("accepted"),
    );
    expect(screen.getByLabelText("Joins on")).toHaveValue("2027-01-18");
  });
});

describe("booking an interview", () => {
  const people = [
    { id: "p1", name: "Isha T." },
    { id: "p2", name: "Kavya T." },
  ];
  const start = {
    interview_id: null,
    version: "",
    starts: "",
    ends: "",
    location: "",
    people: [],
  };
  it("shows who is busy, keeps the ticks and the times, and then asks for a reason", async () => {
    actions.bookInterview.mockImplementation(
      async (_: unknown, data: FormData) => ({
        values: { ...typed(data), people: data.getAll("people").join(" ") },
        conflicts: [
          {
            person_id: "p2",
            busy_from: "2027-01-08T05:30:00Z",
            busy_to: "2027-01-08T06:00:00Z",
            meeting_id: null,
            title: null,
          },
        ],
        seen: "k",
      }),
    );
    render(
      <BookInterviewForm
        candidateId={ID}
        start={start}
        interviewers={people}
      />,
    );
    fireEvent.change(screen.getByLabelText("Starts"), {
      target: { value: "2027-01-08T11:00" },
    });
    fireEvent.change(screen.getByLabelText("Ends"), {
      target: { value: "2027-01-08T11:30" },
    });
    fireEvent.click(screen.getByLabelText("Kavya T."));
    fireEvent.click(screen.getByRole("button", { name: "Book the interview" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Kavya T. is busy on",
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Kavya T.")).toBeChecked(),
    );
    expect(screen.getByLabelText("Isha T.")).not.toBeChecked();
    expect(screen.getByLabelText("Starts")).toHaveValue("2027-01-08T11:00");
    expect(screen.getByLabelText("Reason to save it anyway")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save anyway" })).toBeEnabled();
  });
});
