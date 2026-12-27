import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BrandFormState } from "../../actions";

const sent: Record<string, string>[] = [];
let answer: BrandFormState;
vi.mock("./DeliverablesActions", () => ({
  correctDeliverable: async (_previous: BrandFormState, data: FormData) => {
    sent.push(Object.fromEntries(data) as Record<string, string>);
    return answer;
  },
}));
vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: vi.fn(),
  editBlocker: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { CorrectionForm } from "./DeliverablesForms";
import { correctionValues } from "./DeliverablesModel";

const values = (qty: number | null, why: string | null) =>
  correctionValues({
    id: "m1",
    correction_qty: qty,
    correction_note: why,
    note: null,
  });
const save = async () => {
  const before = sent.length;
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent).toHaveLength(before + 1));
};

beforeEach(() => {
  sent.length = 0;
  answer = { error: "Refused", stale: true, values: { correction_qty: "4" } };
});
afterEach(cleanup);

it("an open form keeps the version it was filled from until the new values are loaded", async () => {
  const { rerender } = render(
    <CorrectionForm current={values(1, "Old")} name="Reels" />,
  );
  rerender(<CorrectionForm current={values(3, "New")} name="Reels" />);
  expect(screen.getByText(/cannot be saved over/)).toBeInTheDocument();
  await save();
  expect(sent[0]).toMatchObject({
    seen: '[1,"Old",null]',
    correction_qty: "1",
  });
  fireEvent.click(screen.getByRole("button", { name: "Load the new values" }));
  expect(screen.getByLabelText("Add or take away")).toHaveValue("3");
  await save();
  expect(sent[1]).toMatchObject({
    seen: '[3,"New",null]',
    correction_qty: "3",
    correction_note: "New",
  });
});

it("after a save the next one goes on from what was stored", async () => {
  render(<CorrectionForm current={values(null, null)} name="Reels" />);
  answer = { saved: true, stored: { ...values(2, "By hand") } };
  await save();
  await screen.findByText("Saved.");
  await waitFor(() =>
    expect(screen.getByLabelText("Add or take away")).toHaveValue("2"),
  );
  await save();
  expect(sent[1]).toMatchObject({
    seen: '[2,"By hand",null]',
    correction_qty: "2",
  });
});
