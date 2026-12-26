import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_MS, ReviewEditor } from "./ReviewEditor";

const { saveReview, shareReview, refresh } = vi.hoisted(() => ({
  saveReview: vi.fn(),
  shareReview: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("../../reviews-actions", () => ({ saveReview, shareReview }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const TEXT = {
  score: 4,
  strengths: "Stored",
  improvements: "",
  goals: [],
  reason: "",
};
const props = (over: object = {}) => ({
  id: "r1",
  personName: "Jai T.",
  correction: false,
  current: TEXT,
  seen: "v1",
  canShare: true,
  whyNotShare: null,
  notFinal: null,
  ...over,
});
const well = () => screen.getByLabelText("What went well");
const type = (value: string) => fireEvent.change(well(), { target: { value } });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  let n = 1;
  saveReview.mockImplementation(async () => ({ ok: true, seen: `v${++n}` }));
  shareReview.mockResolvedValue({ ok: true, seen: "x" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("ReviewEditor", () => {
  it("saves at most every five seconds, also for somebody who never pauses", async () => {
    render(<ReviewEditor {...props()} />);
    for (let i = 0; i < 9; i += 1) {
      type(`Text ${i}`);
      await pass(1000);
    }
    expect(AUTOSAVE_MS).toBe(5000);
    expect(saveReview).toHaveBeenCalledTimes(1);
    expect(saveReview.mock.calls[0][0]).toMatchObject({ id: "r1", seen: "v1" });
    await pass(5000);
    expect(saveReview).toHaveBeenCalledTimes(2);
    // The second save names the version the first one stored.
    expect(saveReview.mock.calls[1][0]).toMatchObject({
      seen: "v2",
      text: { strengths: "Text 8" },
    });
    expect(screen.getByText(/^Saved at/)).toBeVisible();
  });

  it("saves what is typed when the page is left", async () => {
    const { unmount } = render(<ReviewEditor {...props()} />);
    type("Half a sentence");
    unmount();
    await pass(0);
    expect(saveReview).toHaveBeenCalledTimes(1);
    expect(saveReview.mock.calls[0][0]).toMatchObject({
      leaving: true,
      text: { strengths: "Half a sentence" },
    });
  });

  it("an untouched form saves nothing", async () => {
    const { unmount } = render(<ReviewEditor {...props()} />);
    await pass(20_000);
    unmount();
    expect(saveReview).not.toHaveBeenCalled();
  });

  it("a page that was read again keeps the typed text and does not take its newer version", async () => {
    const { rerender } = render(<ReviewEditor {...props()} />);
    type("Mine");
    saveReview.mockResolvedValue({ ok: false, message: "x", stale: true });
    rerender(
      <ReviewEditor
        {...props({ seen: "hr", current: { ...TEXT, strengths: "From HR" } })}
      />,
    );
    expect(well()).toHaveValue("Mine");
    expect(screen.getByRole("alert")).toHaveTextContent(/Somebody else/);
    await pass(AUTOSAVE_MS);
    // Still the version the fields were filled from, so the database refuses it.
    expect(saveReview.mock.calls[0][0]).toMatchObject({ seen: "v1" });
    type("Mine, more");
    await pass(AUTOSAVE_MS * 3);
    expect(saveReview).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Load the new text" }));
    expect(well()).toHaveValue("From HR");
    expect(screen.queryByRole("alert")).toBeNull();
    // Writing goes on from there.
    saveReview.mockResolvedValue({ ok: true, seen: "hr2" });
    type("From HR and me");
    await pass(AUTOSAVE_MS);
    expect(saveReview.mock.calls.at(-1)![0]).toMatchObject({
      seen: "hr",
      text: { strengths: "From HR and me" },
    });
  });

  it("its own saves are not somebody else's", async () => {
    const { rerender } = render(<ReviewEditor {...props()} />);
    type("Mine");
    await pass(AUTOSAVE_MS);
    rerender(
      <ReviewEditor
        {...props({ seen: "v2", current: { ...TEXT, strengths: "Mine" } })}
      />,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks before sharing, says what is missing, and saves first", async () => {
    render(
      <ReviewEditor
        {...props({
          current: { ...TEXT, score: null },
          notFinal: "The period runs until 31 Dec 2026.",
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Share the review" }));
    expect(screen.getByText("Choose a score.")).toBeVisible();
    const share = screen.getByRole("button", { name: "Share with Jai T." });
    expect(share).toBeDisabled();
    expect(screen.getByText(/runs until 31 Dec 2026/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Score"), {
      target: { value: "4.5" },
    });
    expect(share).toBeEnabled();
    fireEvent.click(share);
    await pass(0);
    expect(saveReview.mock.calls[0][0].text.score).toBe(4.5);
    expect(shareReview).toHaveBeenCalledWith({ id: "r1", seen: "v2" });
  });

  it("is not shared when it could not be saved", async () => {
    saveReview.mockResolvedValue({ ok: false, message: "No connection." });
    render(<ReviewEditor {...props()} />);
    type("New");
    fireEvent.click(screen.getByRole("button", { name: "Share the review" }));
    fireEvent.click(screen.getByRole("button", { name: "Share with Jai T." }));
    await pass(0);
    expect(shareReview).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/not shared/);
    expect(well()).toHaveValue("New");
  });

  it("HR writes, but the reviewer shares", () => {
    render(
      <ReviewEditor
        {...props({ canShare: false, whyNotShare: "Isha shares it." })}
      />,
    );
    expect(screen.queryByRole("button", { name: /Share/ })).toBeNull();
    expect(screen.getByText("Isha shares it.")).toBeVisible();
  });

  it("goals are added, dated and removed", async () => {
    render(<ReviewEditor {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a goal" }));
    fireEvent.change(screen.getByLabelText("Goal 1"), {
      target: { value: "Two launches" },
    });
    fireEvent.change(screen.getByLabelText("Goal 1, by when"), {
      target: { value: "2027-03-31" },
    });
    await pass(AUTOSAVE_MS);
    expect(saveReview.mock.calls[0][0].text.goals).toEqual([
      { goal: "Two launches", due_on: "2027-03-31" },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Remove goal 1" }));
    expect(screen.queryByLabelText("Goal 1")).toBeNull();
  });
});
