import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("./_lib/data", () => ({ loadProjects: async () => [] }));
const loadNewProjectDepartments = vi.fn();
vi.mock("../tech/_lib/data", () => ({
  loadNewProjectDepartments: () => loadNewProjectDepartments(),
}));
vi.mock("../tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => <p>Remarks on {pageKey}</p>,
}));
const { default: ProjectsPage } = await import("./page");

const link = () => screen.queryByRole("link", { name: "New project" });

beforeEach(() => requireMe.mockResolvedValue(meFor("account_manager")));
afterEach(cleanup);

it("links to New project for whoever may add one, the Account Manager too (S-18)", async () => {
  loadNewProjectDepartments.mockResolvedValue([
    { code: "seo", name: "SEO", tech: false, needsBrand: true },
  ]);
  render(
    await ProjectsPage({
      searchParams: Promise.resolve({}),
    }),
  );
  expect(link()).toHaveAttribute("href", "/projects/new");
  expect(screen.getByText("Remarks on projects")).toBeInTheDocument();
});

it("has no such link for the others, nor when the database could not say", async () => {
  for (const answer of [[], null]) {
    loadNewProjectDepartments.mockResolvedValue(answer);
    render(
      await ProjectsPage({
        searchParams: Promise.resolve({}),
      }),
    );
    expect(screen.getByRole("heading", { name: "Projects" })).toBeVisible();
    expect(link()).toBeNull();
    cleanup();
  }
});
