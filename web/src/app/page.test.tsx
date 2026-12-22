import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Home from "./page";

describe("home page", () => {
  it("shows the product name", () => {
    render(<Home />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Kiganto OS" }),
    ).toBeInTheDocument();
  });
});
