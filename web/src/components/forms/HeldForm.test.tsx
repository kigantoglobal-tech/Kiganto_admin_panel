import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { HeldForm } from "./HeldForm";

afterEach(cleanup);

/** React writes the value of a controlled field back as its default. */
function Add() {
  const [text, setText] = useState("");
  return (
    <form aria-label="Add a plan" onSubmit={(e) => e.preventDefault()}>
      <input
        aria-label="Budget"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </form>
  );
}
const page = (made: boolean) => (
  <HeldForm form={made ? "change" : "add"} news="Somebody added a plan.">
    {made ? <form aria-label="Change the plan" /> : <Add />}
  </HeldForm>
);
const type = (value: string) => {
  const field = screen.getByLabelText("Budget");
  fireEvent.focusIn(field);
  fireEvent.input(field, { target: { value } });
};

it("shows the other form at once when nothing was typed", () => {
  const { rerender } = render(page(false));
  rerender(page(true));
  expect(screen.getByRole("form", { name: "Change the plan" })).toBeVisible();
  expect(screen.queryByText(/Somebody added/)).toBeNull();
});

it("keeps what was typed until the person lets it go", () => {
  const { rerender } = render(page(false));
  type("50000");
  rerender(page(true));
  expect(screen.getByLabelText("Budget")).toHaveValue("50000");
  expect(screen.getByRole("status")).toHaveTextContent(
    "Somebody added a plan. What you typed is still here.",
  );
  // And at the next reading of the page.
  rerender(page(true));
  expect(screen.getByLabelText("Budget")).toHaveValue("50000");
  fireEvent.click(screen.getByRole("button", { name: /^Leave it/ }));
  expect(screen.getByRole("form", { name: "Change the plan" })).toBeVisible();
  expect(screen.queryByRole("status")).toBeNull();
});

it("goes with the person's own save", () => {
  const { rerender } = render(page(false));
  type("50000");
  fireEvent.submit(screen.getByRole("form"));
  rerender(page(true));
  expect(screen.getByRole("form", { name: "Change the plan" })).toBeVisible();
});
