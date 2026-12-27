import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExitForm, PlaceForm, type PlaceNow } from "./PeopleRolesForms";

const actions = vi.hoisted(() => ({
  savePlace: vi.fn(),
  saveExit: vi.fn(),
  giveRemit: vi.fn(),
  endGrant: vi.fn(),
}));
vi.mock("../actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const U = "b0000000-0000-4000-8000-000000000001";
const D = "c0000000-0000-4000-8000-000000000001";
const E = "c0000000-0000-4000-8000-000000000002";
const NOW: PlaceNow = {
  role: "employee",
  unit_id: U,
  department_id: D,
  manager_id: "m1",
};
const units = [
  {
    id: U,
    code: "agency",
    name: "Agency",
    departments: [
      { id: D, name: "SEO" },
      { id: E, name: "Studio desk" },
    ],
  },
];
const placeForm = (
  current: PlaceNow,
  fixed = { place: false, manager: false },
) => (
  <PlaceForm
    id="p1"
    current={current}
    roles={["team_lead", "employee"]}
    units={units}
    managers={[
      { id: "m1", name: "Isha T." },
      { id: "m2", name: "Ravi T." },
    ]}
    fixed={fixed}
  />
);
const sent = (mock: ReturnType<typeof vi.fn>, call = 0) =>
  mock.mock.calls[call]![1] as FormData;

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("PlaceForm", () => {
  it("an open form keeps the values it was filled with when somebody else changes the person", async () => {
    actions.savePlace.mockResolvedValue({ error: "Changed.", stale: true });
    const { rerender } = render(placeForm(NOW));
    fireEvent.change(screen.getByLabelText("Role"), {
      target: { value: "team_lead" },
    });
    rerender(placeForm({ ...NOW, manager_id: "m2" }));
    expect(
      screen.getByText(/This was changed after the fields here were filled in/),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Save role and place" }),
    );
    await waitFor(() => expect(actions.savePlace).toHaveBeenCalled());
    const data = sent(actions.savePlace);
    expect(JSON.parse(data.get("was") as string)).toEqual(NOW);
    expect(data.get("manager_id")).toBe("m1");
    expect(data.get("role")).toBe("team_lead");
  });

  it("loads the new values when asked", () => {
    const { rerender } = render(placeForm(NOW));
    rerender(placeForm({ ...NOW, manager_id: "m2", department_id: E }));
    fireEvent.click(
      screen.getByRole("button", { name: "Load the new values" }),
    );
    expect(screen.getByLabelText("Manager")).toHaveValue("m2");
    expect(screen.getByLabelText("Unit and department")).toHaveValue(
      `${U}/${E}`,
    );
  });

  it("sends what the reader may not change as it was", async () => {
    actions.savePlace.mockResolvedValue({ saved: true });
    render(placeForm(NOW, { place: true, manager: true }));
    expect(screen.queryByLabelText("Manager")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Save role and place" }),
    );
    await waitFor(() => expect(actions.savePlace).toHaveBeenCalled());
    const data = sent(actions.savePlace);
    expect(data.get("place")).toBe(`${U}/${D}`);
    expect(data.get("manager_id")).toBe("m1");
  });
});

describe("ExitForm", () => {
  const exit = (exit_on: string | null, status: string, work = "") => (
    <ExitForm
      id="p1"
      name="Jai T."
      current={{ exit_on, employment_status: status }}
      work={work}
    />
  );

  it("names what is still with the person and asks to confirm it", () => {
    render(exit(null, "active", "3 tasks, 1 brand"));
    expect(
      screen.getByRole("checkbox", {
        name: "I know that this is still with Jai T.: 3 tasks, 1 brand",
      }),
    ).not.toBeChecked();
    expect(screen.queryByRole("button", { name: /staying|again/ })).toBeNull();
  });

  it("HR is told who brings back somebody in a post", () => {
    render(
      <ExitForm
        id="p1"
        name="Dev T."
        current={{ exit_on: "2025-01-04", employment_status: "exited" }}
        work=""
        bringsBack={false}
      />,
    );
    expect(
      screen.getByText(/Only the Business Head or the Founder/),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /again/ })).toBeNull();
  });

  it("takes a last day or an exit back", async () => {
    actions.saveExit.mockResolvedValue({
      saved: true,
      stored: { exit_on: null, employment_status: "active" },
    });
    const { unmount } = render(exit("2055-01-04", "notice"));
    fireEvent.click(screen.getByRole("button", { name: "They are staying" }));
    await waitFor(() => expect(actions.saveExit).toHaveBeenCalled());
    expect(sent(actions.saveExit).get("back")).toBe("yes");
    expect(
      await screen.findByText("No last working day is set."),
    ).toBeVisible();
    unmount();
    render(exit("2025-01-04", "exited"));
    expect(screen.getByText(/Jai T. has left/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "They work here again" }),
    ).toBeVisible();
  });
});
