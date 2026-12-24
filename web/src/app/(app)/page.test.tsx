import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import HomePage from "./page";

const requireMe = vi.fn();
const loadHomePage = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: () => requireMe(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));
vi.mock("@/components/home/data", () => ({
  loadHomePage: (role: string) => loadHomePage(role),
}));
// The homes read the database; here each stands in as a marker.
vi.mock("@/components/home/LeadershipHome", () => ({
  LeadershipHome: () => <div data-testid="home">leadership</div>,
}));
vi.mock("@/components/home/ManagerHome", () => ({
  ManagerHome: () => <div data-testid="home">manager</div>,
}));
vi.mock("@/components/home/PersonalHome", () => ({
  PersonalHome: () => <div data-testid="home">personal</div>,
}));
vi.mock("@/components/home/AdminHome", () => ({
  AdminHome: () => <div data-testid="home">admin</div>,
}));
// P1-T20: the person's get-started steps sit above every home.
vi.mock("@/components/home/GetStarted", () => ({
  GetStarted: () => <div data-testid="get-started">get started</div>,
}));
// P1-T22: the person's own Google Sheet, under Get started.
vi.mock("./home/_components/MySheetCard", () => ({
  MySheetCard: () => <div data-testid="my-sheet">my sheet</div>,
}));

beforeEach(() => {
  requireMe.mockReset();
  loadHomePage.mockReset();
});
afterEach(cleanup);

async function renderPage() {
  render(await HomePage());
}

describe("home page (P1-T19 role home router)", () => {
  it.each([
    ["founder", "home/founder", "leadership"],
    ["business_head", "home/business_head", "leadership"],
    ["team_lead", "home/team_lead", "manager"],
    ["operations_head", "home/operations_head", "manager"],
    ["employee", "home/employee", "personal"],
    ["hr", "home/hr", "personal"],
    ["portal_admin", "home/portal_admin", "admin"],
  ] as const)(
    "%s with home_page %s opens the %s home",
    async (role, homePage, layout) => {
      requireMe.mockResolvedValue(meFor(role));
      loadHomePage.mockResolvedValue({ ok: true, value: homePage });
      await renderPage();
      expect(loadHomePage).toHaveBeenCalledWith(role);
      expect(screen.getByTestId("home")).toHaveTextContent(layout);
      // P1-T20: Get started comes first, on every home.
      expect(
        screen
          .getByTestId("get-started")
          .compareDocumentPosition(screen.getByTestId("home")) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        document.querySelector(`[data-home-page="${homePage}"]`),
      ).not.toBeNull();
      expect(document.querySelector("[data-home-fallback]")).toBeNull();
    },
  );

  it("follows home_page, not the role: an admin can point a role at another layout", async () => {
    requireMe.mockResolvedValue(meFor("employee"));
    loadHomePage.mockResolvedValue({ ok: true, value: "home/manager" });
    await renderPage();
    expect(screen.getByTestId("home")).toHaveTextContent("manager");
  });

  it("shows the heading and, for an unset or unknown home_page, the own-work home with a note", async () => {
    requireMe.mockResolvedValue(meFor("finance"));
    loadHomePage.mockResolvedValue({ ok: true, value: undefined });
    await renderPage();
    expect(
      screen.getByRole("heading", { level: 1, name: "Home" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/home layout is not set, so this shows your own work/),
    ).toBeInTheDocument();
  });

  it("says so when role_profiles cannot be read, and shows no numbers", async () => {
    requireMe.mockResolvedValue(meFor("employee"));
    loadHomePage.mockResolvedValue({ ok: false });
    await renderPage();
    expect(
      screen.getByText(/Your home page could not be loaded/),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("home")).toBeNull();
  });

  it("renders nothing when requireMe() redirects (P1-T08 security L-1)", async () => {
    requireMe.mockImplementation(async () => {
      throw new Error("NEXT_REDIRECT /no-access");
    });
    await expect(HomePage()).rejects.toThrow("NEXT_REDIRECT /no-access");
    expect(requireMe).toHaveBeenCalledTimes(1);
    expect(loadHomePage).not.toHaveBeenCalled();
  });
});
