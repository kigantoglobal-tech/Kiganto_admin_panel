import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AskLeaveForm,
  CapacityForm,
  LeaveButtons,
  PersonForm,
  type PersonStart,
  PrivateForm,
} from "./PeopleForms";

// The real useActionState: React resets the form after each answer.
const actions = vi.hoisted(() => ({
  askLeave: vi.fn(),
  moveLeave: vi.fn(),
  askHr: vi.fn(),
  moveHrRequest: vi.fn(),
  assignPolicy: vi.fn(),
  acknowledgePolicy: vi.fn(),
  savePerson: vi.fn(),
  saveCapacity: vi.fn(),
  savePrivate: vi.fn(),
}));
vi.mock("../actions", () => actions);
vi.mock("@/app/(app)/blockers/actions", () => ({}));
vi.mock("./JoinerSetupPanel.actions", () => ({ tickJoinerItem: vi.fn() }));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const ID = "40600000-0000-4000-8000-000000000001";
const lastSent = (action: ReturnType<typeof vi.fn>) =>
  Object.fromEntries(action.mock.lastCall?.[1] as FormData);
const refuse = async (_previous: unknown, data: FormData) => ({
  error: "Refused.",
  values: Object.fromEntries(data) as Record<string, string>,
});

const PERSON: PersonStart = {
  full_name: "Jai Test",
  display_name: "Jai T.",
  designation: null,
  employee_code: null,
  work_phone: null,
  location: "Pune",
  employment_type: "full_time",
  employment_status: "active",
  joined_on: null,
  probation_ends_on: null,
  manager_id: "m1",
  capacity_points_per_week: null,
  daily_update_required: true,
  working_days: [1, 2, 3, 4, 5],
};
const MANAGERS = [
  { id: "m1", name: "Isha T." },
  { id: "m2", name: "Chitra T." },
];

describe("ask for leave", () => {
  it("keeps every typed field, the dropdown too, after two refused saves", async () => {
    actions.askLeave.mockImplementation(refuse);
    render(<AskLeaveForm />);
    fireEvent.change(screen.getByLabelText("Kind of leave"), {
      target: { value: "sick" },
    });
    fireEvent.change(screen.getByLabelText("First day"), {
      target: { value: "2027-01-04" },
    });
    fireEvent.change(screen.getByLabelText("Last day"), {
      target: { value: "2027-01-05" },
    });
    fireEvent.change(screen.getByLabelText("Reason (optional)"), {
      target: { value: "Fever" },
    });
    for (const round of [1, 2]) {
      fireEvent.click(screen.getByRole("button", { name: "Ask for leave" }));
      await waitFor(() =>
        expect(actions.askLeave).toHaveBeenCalledTimes(round),
      );
      await screen.findByText("Refused.");
      expect(lastSent(actions.askLeave)).toEqual({
        kind: "sick",
        from_date: "2027-01-04",
        to_date: "2027-01-05",
        reason: "Fever",
      });
      await waitFor(() =>
        expect(screen.getByLabelText("Kind of leave")).toHaveValue("sick"),
      );
      expect(screen.getByLabelText("Reason (optional)")).toHaveValue("Fever");
    }
  });
});

describe("leave buttons", () => {
  it("name whose request they move, and send the version that was shown", async () => {
    actions.moveLeave.mockResolvedValue({ saved: true });
    render(
      <LeaveButtons
        id={ID}
        seen="v1"
        about="Jai T., Mon 4 Jan"
        decide
        cancel={null}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Decline, Jai T., Mon 4 Jan" }),
    );
    await waitFor(() => expect(actions.moveLeave).toHaveBeenCalled());
    expect(lastSent(actions.moveLeave)).toEqual({
      id: ID,
      seen: "v1",
      to: "declined",
    });
  });
  it("show nothing when there is nothing to do", () => {
    const { container } = render(
      <LeaveButtons id={ID} seen="v1" about="x" decide={false} cancel={null} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("the record form", () => {
  it("an open form keeps the values it was filled from when a newer record arrives", async () => {
    actions.savePerson.mockImplementation(refuse);
    const { rerender } = render(
      <PersonForm id={ID} current={PERSON} managers={MANAGERS} />,
    );
    fireEvent.change(screen.getByLabelText("Location"), {
      target: { value: "Mumbai" },
    });
    // Someone else moved the person: the page refreshed under the open form.
    const newer = { ...PERSON, location: "Delhi", designation: "Lead" };
    rerender(<PersonForm id={ID} current={newer} managers={MANAGERS} />);
    expect(screen.getByLabelText("Location")).toHaveValue("Mumbai");
    expect(screen.getByText(/changed after the fields here/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Save the record" }));
    await waitFor(() => expect(actions.savePerson).toHaveBeenCalled());
    const was = JSON.parse(String(lastSent(actions.savePerson).was));
    expect(was).toEqual(PERSON);

    fireEvent.click(
      screen.getByRole("button", { name: "Load the new values" }),
    );
    expect(screen.getByLabelText("Designation")).toHaveValue("Lead");
  });

  it("after its own save it compares with what it stored", async () => {
    actions.savePerson.mockResolvedValue({
      saved: true,
      message: "Saved.",
      stored: { location: "Mumbai", working_days: [1, 2] },
    });
    render(<PersonForm id={ID} current={PERSON} managers={null} />);
    expect(screen.queryByLabelText("Manager")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save the record" }));
    expect(await screen.findByText("Saved.")).toBeVisible();
    await waitFor(() =>
      expect(screen.getByLabelText("Location")).toHaveValue("Mumbai"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save the record" }));
    await waitFor(() => expect(actions.savePerson).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String(lastSent(actions.savePerson).was))).toEqual({
      ...PERSON,
      location: "Mumbai",
      working_days: [1, 2],
    });
  });

  it("does not offer leaving or a role, and shows a missing capacity as empty", () => {
    render(<PersonForm id={ID} current={PERSON} managers={MANAGERS} />);
    const status = screen.getByLabelText("Status");
    expect(status).not.toHaveTextContent("Exited");
    expect(screen.queryByLabelText("Role")).toBeNull();
    expect(screen.getByLabelText("Capacity, points a week")).toHaveValue(null);
  });

  it("the Team Lead's capacity form keeps its old value too", async () => {
    actions.saveCapacity.mockImplementation(refuse);
    const { rerender } = render(
      <CapacityForm id={ID} current={{ capacity_points_per_week: 20 }} />,
    );
    rerender(
      <CapacityForm id={ID} current={{ capacity_points_per_week: 30 }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save the capacity" }));
    await waitFor(() => expect(actions.saveCapacity).toHaveBeenCalled());
    expect(lastSent(actions.saveCapacity).was).toBe(
      '{"capacity_points_per_week":20}',
    );
  });
});

describe("the private form", () => {
  const DETAILS = {
    personal_email: "",
    personal_phone: "+91 00000 40601",
    date_of_birth: "",
    emergency_contact: "",
    documents_complete: false,
    version: "v1",
  };

  it("has the five fields and nothing about salary, bank, PAN or Aadhaar", () => {
    const { container } = render(<PrivateForm id={ID} current={DETAILS} />);
    const names = [
      ...container.querySelectorAll("input:not([type=hidden])"),
    ].map((i) => i.getAttribute("name"));
    expect(names).toEqual([
      "personal_email",
      "personal_phone",
      "date_of_birth",
      "emergency_contact",
      "documents_complete",
    ]);
    expect(container.textContent).not.toMatch(/salary|bank|PAN|aadhaar/i);
    expect(screen.getAllByText("Not recorded yet.")).toHaveLength(3);
  });

  it("keeps the first version under a refresh, and takes the new one after its own save", async () => {
    actions.savePrivate.mockImplementationOnce(refuse);
    const { rerender } = render(<PrivateForm id={ID} current={DETAILS} />);
    fireEvent.click(
      screen.getByLabelText("All joining documents are received"),
    );
    rerender(<PrivateForm id={ID} current={{ ...DETAILS, version: "v2" }} />);
    const save = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Save the private details" }),
      );
    save();
    await screen.findByText("Refused.");
    expect(lastSent(actions.savePrivate)).toMatchObject({
      version: "v1",
      documents_complete: "on",
    });
    await waitFor(() =>
      expect(
        screen.getByLabelText("All joining documents are received"),
      ).toBeChecked(),
    );
    actions.savePrivate.mockResolvedValueOnce({
      saved: true,
      stored: { ...DETAILS, documents_complete: true, version: "v3" },
    });
    save();
    await screen.findByText("Saved.");
    actions.savePrivate.mockImplementationOnce(refuse);
    save();
    await waitFor(() => expect(actions.savePrivate).toHaveBeenCalledTimes(3));
    expect(lastSent(actions.savePrivate).version).toBe("v3");
  });
});
