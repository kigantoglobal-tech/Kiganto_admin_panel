import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import HomePage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: () => requireMe(),
}));
// The Overview KPI tiles (P1-T10) read the database; none here.
vi.mock("./kpis/_components/scorecard-data", () => ({
  loadScorecard: async () => null,
}));

beforeEach(() => {
  requireMe.mockReset();
});
afterEach(cleanup);

// Moved from app/page.test.tsx (P0-T04) when the home page moved into the
// (app) shell (P1-T08).
describe("home page", () => {
  it("shows the page heading and what will appear there", async () => {
    requireMe.mockResolvedValue(meFor("account_manager"));
    render(await HomePage());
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

  it("renders nothing when requireMe() redirects (P1-T08 security L-1)", async () => {
    requireMe.mockImplementation(async () => {
      throw new Error("NEXT_REDIRECT /no-access");
    });
    await expect(HomePage()).rejects.toThrow("NEXT_REDIRECT /no-access");
    expect(requireMe).toHaveBeenCalledTimes(1);
  });
});
