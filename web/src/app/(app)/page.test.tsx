import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HomePage from "./page";

// Moved from app/page.test.tsx (P0-T04) when the home page moved into the
// (app) shell (P1-T08).
describe("home page", () => {
  it("shows the page heading and what will appear there", () => {
    render(<HomePage />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Home" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Your home page is on its way",
      }),
    ).toBeInTheDocument();
  });
});
