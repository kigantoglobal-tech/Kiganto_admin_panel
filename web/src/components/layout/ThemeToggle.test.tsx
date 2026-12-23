import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stubMatchMedia } from "./testing";
import { ThemeToggle } from "./ThemeToggle";

const html = document.documentElement;

beforeEach(() => {
  html.className = "";
  window.localStorage.clear();
});
afterEach(cleanup);

describe("ThemeToggle", () => {
  it("switches between day and night and keeps the choice", async () => {
    stubMatchMedia(false);
    render(<ThemeToggle />);
    fireEvent.click(
      screen.getByRole("button", { name: "Switch to night theme" }),
    );
    expect(html).toHaveClass("dark");
    expect(window.localStorage.getItem("kos-theme")).toBe("dark");
    // The label follows the class on <html> (a MutationObserver).
    const toDay = await screen.findByRole("button", {
      name: "Switch to day theme",
    });
    fireEvent.click(toDay);
    expect(html).not.toHaveClass("dark");
    expect(window.localStorage.getItem("kos-theme")).toBe("light");
  });

  it("follows a change of the system theme while nothing is saved", async () => {
    const listeners = stubMatchMedia(true);
    render(<ThemeToggle />);
    act(() => listeners.forEach((listener) => listener()));
    expect(html).toHaveClass("dark");
    expect(window.localStorage.getItem("kos-theme")).toBeNull();
    expect(
      await screen.findByRole("button", { name: "Switch to day theme" }),
    ).toBeInTheDocument();
  });
});
