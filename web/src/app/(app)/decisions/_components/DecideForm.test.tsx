import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => [] as Record<string, string>[]);
vi.mock("../actions", () => ({
  raiseDecision: vi.fn(),
  decideDecision: async (_previous: object, data: FormData) => {
    const values = Object.fromEntries(data) as Record<string, string>;
    sent.push(values);
    return { error: "Refused", stale: true, values };
  },
}));
vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: vi.fn(),
  editBlocker: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { decideSchema } from "../_lib/schema";
import { DecideForm } from "./DecisionForms";

afterEach(cleanup);
const OPEN = {
  status: "open",
  decision: null as string | null,
  required_by: "2027-01-05",
  updated_at: "v1",
};

it("an answer typed on an old page does not pass for one to the new version", async () => {
  const { rerender } = render(<DecideForm id="d1" current={OPEN} />);
  rerender(
    <DecideForm
      id="d1"
      current={{
        ...OPEN,
        status: "decided",
        decision: "Yes",
        updated_at: "v2",
      }}
    />,
  );
  fireEvent.change(screen.getByLabelText("What was decided"), {
    target: { value: "No" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Decide" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({
    seen: "v1",
    status: "decided",
    decision: "No",
  });
  fireEvent.click(
    await screen.findByRole("button", { name: "Load the new values" }),
  );
  expect(screen.getByLabelText("What was decided")).toHaveValue("Yes");
  expect(
    screen.getByRole("button", { name: "Save decision" }),
  ).toBeInTheDocument();
});

it("Defer asks for a new day after today; the other answers do not (S-21)", () => {
  const answer = (status: string, required_by?: string) =>
    decideSchema.safeParse({
      id: "de900000-0000-4000-8000-000000000001",
      seen: "v1",
      status,
      decision: "Yes",
      required_by,
    }).success;
  expect(answer("deferred")).toBe(false);
  expect(answer("deferred", "")).toBe(false);
  expect(answer("deferred", "2020-01-01")).toBe(false);
  expect(answer("deferred", "2999-01-01")).toBe(true);
  expect(answer("decided", "")).toBe(true);
  expect(answer("open")).toBe(true);
});
