import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  coversToSend,
  DelegationForm,
  formProblem,
  spanDays,
} from "./DelegationForm";
import { coversText, DelegationList, stateOf } from "./DelegationList";

const createDelegation = vi.fn();
const endDelegation = vi.fn();
vi.mock("@/components/access/actions", () => ({
  createDelegation: (input: unknown) => createDelegation(input),
  endDelegation: (id: unknown) => endDelegation(id),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

beforeEach(() => {
  createDelegation.mockReset();
  endDelegation.mockReset();
});
afterEach(cleanup);

const ME = { id: "a0000000-0000-4000-8000-000000000009", name: "Isha T." };
const PEOPLE = [
  ME,
  { id: "a0000000-0000-4000-8000-000000000010", name: "Jai T." },
  { id: "a0000000-0000-4000-8000-000000000011", name: "Kavya T." },
];

describe("coversToSend", () => {
  it("keeps remarks only when the writer may not hand over the rest", () => {
    expect(coversToSend(["approvals", "remarks", "alerts"], true)).toEqual([
      "remarks",
    ]);
    expect(coversToSend(["approvals", "remarks"], false)).toEqual([
      "approvals",
      "remarks",
    ]);
  });
});

describe("formProblem", () => {
  const ok = {
    fromId: ME.id,
    toId: PEOPLE[1].id,
    startsOn: "2026-12-23",
    endsOn: "2026-12-30",
    covers: ["approvals" as const],
    today: "2026-12-23",
  };
  it("says what the database would say", () => {
    expect(formProblem(ok)).toBeNull();
    expect(formProblem({ ...ok, toId: ME.id })).toBe(
      "A delegation goes from one person to another.",
    );
    expect(formProblem({ ...ok, endsOn: "2026-12-22" })).toBe(
      "The last day comes on or after the first day.",
    );
    expect(formProblem({ ...ok, endsOn: "2027-03-23" })).toBe(
      "A delegation covers at most 90 days.",
    );
    expect(formProblem({ ...ok, covers: [] })).toBe(
      "Pick what moves to the delegate.",
    );
    expect(spanDays("2026-12-23", "2027-03-22")).toBe(90);
  });
});

describe("DelegationForm", () => {
  it("delegates my own work to a colleague, never to myself", async () => {
    createDelegation.mockResolvedValue({ ok: true });
    render(
      <DelegationForm
        me={ME}
        forOthers={false}
        noSelfCover={false}
        people={PEOPLE}
        today="2026-12-23"
      />,
    );
    const who = screen.getByLabelText("Who covers");
    expect(
      Array.from((who as HTMLSelectElement).options).map((o) => o.textContent),
    ).toEqual(["Pick a colleague", "Jai T.", "Kavya T."]);
    fireEvent.change(who, { target: { value: PEOPLE[1].id } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Alerts/ }));
    fireEvent.click(screen.getByRole("button", { name: "Set up cover" }));
    expect(await screen.findByText("Cover set up.")).toBeInTheDocument();
    expect(createDelegation).toHaveBeenCalledWith({
      fromPersonId: ME.id,
      toPersonId: PEOPLE[1].id,
      startsOn: "2026-12-23",
      endsOn: "2026-12-23",
      covers: ["approvals", "remarks"],
    });
  });

  it("lets HR pick the person away, and never offers HR as the cover", () => {
    const hr = PEOPLE[2];
    render(
      <DelegationForm
        me={hr}
        forOthers
        noSelfCover
        people={PEOPLE}
        today="2026-12-23"
      />,
    );
    fireEvent.change(screen.getByLabelText("Person away"), {
      target: { value: ME.id },
    });
    const names = Array.from(
      (screen.getByLabelText("Who covers") as HTMLSelectElement).options,
    ).map((o) => o.textContent);
    expect(names).toEqual(["Pick a colleague", "Jai T."]);
  });

  it("for someone else's cover, HR hands over remarks only (security H-1, M-2)", () => {
    const hr = PEOPLE[2];
    render(
      <DelegationForm
        me={hr}
        forOthers
        noSelfCover
        people={PEOPLE}
        today="2026-12-23"
      />,
    );
    fireEvent.change(screen.getByLabelText("Person away"), {
      target: { value: ME.id },
    });
    expect(screen.getByRole("checkbox", { name: /Approvals/ })).toBeDisabled();
    expect(
      screen.getByRole("checkbox", { name: /Approvals/ }),
    ).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Alerts/ })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Remarks/ })).toBeChecked();
    expect(
      screen.getByText(
        /Only the person away, the Founder or the Business Head/,
      ),
    ).toBeInTheDocument();
  });

  it("the Founder and the Business Head may hand over everything for anyone", () => {
    const hr = PEOPLE[2];
    render(
      <DelegationForm
        me={hr}
        forOthers
        noSelfCover={false}
        fullCoverForOthers
        people={PEOPLE}
        today="2026-12-23"
      />,
    );
    fireEvent.change(screen.getByLabelText("Person away"), {
      target: { value: ME.id },
    });
    expect(screen.getByRole("checkbox", { name: /Approvals/ })).toBeEnabled();
    expect(screen.getByRole("checkbox", { name: /Approvals/ })).toBeChecked();
  });
});

describe("DelegationList", () => {
  const row = {
    id: "7e000000-0000-4000-8000-000000000001",
    fromName: "Isha T.",
    toName: "Jai T.",
    startsOn: "2026-12-20",
    endsOn: "2026-12-26",
    covers: ["approvals", "remarks"],
    mineAway: true,
    mineCover: false,
    canEnd: true,
  };
  it("names the state and the covers", () => {
    expect(stateOf(row, "2026-12-23")).toBe("running");
    expect(stateOf(row, "2026-12-19")).toBe("upcoming");
    expect(stateOf(row, "2026-12-27")).toBe("ended");
    expect(coversText(["approvals", "remarks", "alerts"])).toBe(
      "Approvals, remarks and alerts",
    );
  });

  it("ends a running cover", async () => {
    endDelegation.mockResolvedValue({ ok: true });
    render(<DelegationList rows={[row]} today="2026-12-23" />);
    expect(
      screen.getByRole("article", { name: "Jai T. covers for you" }),
    ).toHaveTextContent("Running");
    fireEvent.click(
      screen.getByRole("button", { name: "End cover: Jai T. covers for you" }),
    );
    expect(await screen.findByText("Cover ended.")).toBeInTheDocument();
    expect(endDelegation).toHaveBeenCalledWith(row.id);
  });

  it("has an empty state", () => {
    render(<DelegationList rows={[]} today="2026-12-23" />);
    expect(
      screen.getByRole("heading", { name: "No cover set up" }),
    ).toBeInTheDocument();
  });
});
