import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReopenAction } from "./Composer";

// P1-T15 round 2, QA-3: the typed reason stays until the reopen succeeds
// (G-15), and focus returns to the Reopen button.
afterEach(cleanup);

function open(onAction: (a: string, reason?: string) => Promise<boolean>) {
  render(<ReopenAction busy={null} onAction={onAction} />);
  fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
  const input = screen.getByLabelText("Reason for reopening (optional)");
  fireEvent.change(input, { target: { value: "The brand sent new files" } });
  return input;
}

describe("ReopenAction", () => {
  it("keeps the typed reason and the form open when the reopen fails", async () => {
    const onAction = vi.fn(async () => false);
    open(onAction);
    await act(async () => {
      fireEvent.submit(
        screen.getByRole("form", { name: "Reopen this remark" }),
      );
    });
    expect(onAction).toHaveBeenCalledWith(
      "reopened",
      "The brand sent new files",
    );
    expect(
      screen.getByLabelText("Reason for reopening (optional)"),
    ).toHaveValue("The brand sent new files");
  });

  it("clears the form after a successful reopen and focuses the Reopen button", async () => {
    const onAction = vi.fn(async () => true);
    open(onAction);
    await act(async () => {
      fireEvent.submit(
        screen.getByRole("form", { name: "Reopen this remark" }),
      );
    });
    expect(screen.queryByRole("form")).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Reopen" })).toHaveFocus(),
    );
    // Opening it again starts empty.
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    expect(
      screen.getByLabelText("Reason for reopening (optional)"),
    ).toHaveValue("");
  });

  it("returns focus to the Reopen button after Cancel, without reopening", async () => {
    const onAction = vi.fn(async () => true);
    open(onAction);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onAction).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Reopen" })).toHaveFocus(),
    );
  });

  it("sends no reason when the field is left empty", async () => {
    const onAction = vi.fn(async () => true);
    render(<ReopenAction busy={null} onAction={onAction} />);
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    await act(async () => {
      fireEvent.submit(
        screen.getByRole("form", { name: "Reopen this remark" }),
      );
    });
    expect(onAction).toHaveBeenCalledWith("reopened", undefined);
  });
});
