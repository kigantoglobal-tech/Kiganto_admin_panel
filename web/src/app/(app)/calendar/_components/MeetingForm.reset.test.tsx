import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MeetingForm } from "./MeetingForm";

// The real useActionState: React resets the form after each answer, which
// calendar.test.tsx (a mocked state) cannot show.
const saveMeeting = vi.hoisted(() => vi.fn());
vi.mock("../actions", () => ({ saveMeeting }));
vi.mock("@/app/(app)/blockers/actions", () => ({}));
afterEach(cleanup);

const LOKESH = "a0000000-0000-4000-8000-000000000012";

it("an unticked Required box stays unticked after a refused save, as it was sent", async () => {
  saveMeeting.mockImplementation(
    async (_previous: unknown, data: FormData) => ({
      error: `Refused ${saveMeeting.mock.calls.length}`,
      values: Object.fromEntries(data),
    }),
  );
  render(
    <MeetingForm
      me={{ id: "a0000000-0000-4000-8000-000000000001", label: "Asha T." }}
      people={[{ id: LOKESH, label: "Lokesh T." }]}
      brands={[]}
      opportunities={[]}
      initial={{ starts: "2027-01-04T11:00", ends: "2027-01-04T11:30" }}
      googleConnected={false}
    />,
  );
  const box = () => screen.getByLabelText("Lokesh T. is required");
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Plan" },
  });
  fireEvent.change(screen.getByLabelText("Add a person"), {
    target: { value: LOKESH },
  });
  expect(box()).toBeChecked();
  fireEvent.click(box());
  for (const round of [1, 2]) {
    fireEvent.click(screen.getByRole("button", { name: "Book meeting" }));
    await waitFor(() =>
      expect(screen.getByText(`Refused ${round}`)).toBeVisible(),
    );
    const sent = saveMeeting.mock.lastCall?.[1] as FormData;
    expect(JSON.parse(String(sent.get("people")))[1]).toEqual({
      id: LOKESH,
      required: false,
    });
    expect(box()).not.toBeChecked();
  }
  fireEvent.click(box());
  expect(box()).toBeChecked();
});
