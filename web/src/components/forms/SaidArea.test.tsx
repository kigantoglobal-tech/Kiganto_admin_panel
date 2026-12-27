import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AnnounceArea,
  useAnnounce,
} from "@/app/(app)/brands/_components/Filled";
import { SaidArea, useSay } from "./SaidArea";

// The confirmation of a row that leaves its list stands in one place of the
// page. When that place is built anew by the refresh after the save, it must
// still be there (f23-competitors-budget.spec.ts, "tracked to done").

let late: ((text: string) => void) | null = null;
function Row({ use }: { use: () => ((text: string) => void) | null }) {
  const say = use();
  return (
    <button
      type="button"
      onClick={() => {
        late = say;
        say?.("Saved as done.");
      }}
    >
      Save
    </button>
  );
}
const AREAS = {
  SaidArea: (key: string, row: boolean) => (
    <SaidArea key={key} place="list">
      {row ? <Row use={useSay} /> : null}
    </SaidArea>
  ),
  AnnounceArea: (key: string, row: boolean) => (
    <AnnounceArea key={key} headingId="list-heading">
      {row ? <Row use={useAnnounce} /> : null}
    </AnnounceArea>
  ),
};

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe.each(Object.entries(AREAS))("%s", (_name, area) => {
  const save = () =>
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

  it("says it after the row is gone", () => {
    const { rerender } = render(area("a", true));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    save();
    rerender(area("a", false));
    expect(screen.getByRole("status")).toHaveTextContent("Saved as done.");
  });

  it("says it again when the page around it is built anew", async () => {
    const { rerender } = render(area("a", true));
    save();
    rerender(area("b", false));
    expect(await screen.findByText("Saved as done.")).toBeVisible();
  });

  it("says it when the form still holds the old place", () => {
    const { rerender } = render(area("a", true));
    save();
    rerender(area("b", false));
    act(() => late?.("Saved once more."));
    expect(screen.getByRole("status")).toHaveTextContent("Saved once more.");
  });

  it("does not come back later", () => {
    vi.useFakeTimers();
    const { unmount } = render(area("a", true));
    save();
    unmount();
    vi.advanceTimersByTime(10_000);
    render(area("a", false));
    act(() => vi.runAllTicks());
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
