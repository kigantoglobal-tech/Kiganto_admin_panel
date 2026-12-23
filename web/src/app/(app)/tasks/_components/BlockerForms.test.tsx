import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: vi.fn(),
  editBlocker: vi.fn(),
}));

import { describedBy, Field } from "./BlockerForms";

afterEach(cleanup);

describe("Field ties its hint and error to the control (QA D5)", () => {
  it("joins the ids, hint first", () => {
    expect(describedBy("x")).toBeUndefined();
    expect(describedBy("x", "Bad")).toBe("x-error");
    expect(describedBy("x", "Bad", "Help")).toBe("x-hint x-error");
  });
  it("sets aria-describedby and aria-invalid on the control", () => {
    render(
      <Field
        id="owner"
        label="Owner"
        hint="Who resolves it."
        error="Choose from the list."
      >
        <select id="owner" />
      </Field>,
    );
    const control = screen.getByLabelText("Owner");
    expect(control.getAttribute("aria-describedby")).toBe(
      "owner-hint owner-error",
    );
    expect(control.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Who resolves it.").id).toBe("owner-hint");
  });
  it("leaves a valid control with no hint undescribed", () => {
    render(
      <Field id="next" label="Next action">
        <textarea id="next" />
      </Field>,
    );
    const control = screen.getByLabelText("Next action");
    expect(control.hasAttribute("aria-describedby")).toBe(false);
    expect(control.hasAttribute("aria-invalid")).toBe(false);
  });
});
