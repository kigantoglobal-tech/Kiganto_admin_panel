import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import { axeFindings } from "../axe-testing";
import RolesPage from "./page";

const requireMe = vi.fn();
const loadRoleKpis = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("./_lib/data", () => ({ loadRoleKpis }));

beforeEach(() => {
  loadRoleKpis.mockReset();
  loadRoleKpis.mockResolvedValue(
    new Map([
      ["team_lead", ["Department task closure"]],
      ["finance", []],
    ]),
  );
});
afterEach(cleanup);
const show = async (role: AppRole) => {
  requireMe.mockResolvedValue(meFor(role));
  return render(await RolesPage());
};

it.each(APP_ROLES)("%s reads it, or is told who does", async (role) => {
  await show(role);
  const opens = role === "founder" || role === "business_head";
  expect(screen.queryByRole("table") !== null).toBe(opens);
  expect(loadRoleKpis).toHaveBeenCalledTimes(opens ? 1 : 0);
  if (!opens)
    expect(
      screen.getByText(/is read by the Founder and the Business Head/),
    ).toBeVisible();
});

it("marks the reader's own column and card, in words too, and changes nothing", async () => {
  const { container } = await show("business_head");
  expect(
    screen.getByRole("columnheader", { name: /Business Head\s*You/ }),
  ).toHaveClass("bg-selected");
  const row = container.querySelector('[data-module="Audit log"]')!;
  expect(row.querySelector('[data-cell="business_head"]')).toHaveClass(
    "bg-selected",
  );
  expect(row.querySelector('[data-cell="hr"]')).toHaveTextContent("Nothing");
  expect(row.querySelector('[data-cell="portal_admin"]')).toHaveTextContent(
    "Sees all",
  );
  const mine = screen.getByRole("region", { name: "Business Head" });
  expect(within(mine).getByText("Your role")).toBeVisible();
  expect(screen.getAllByText("Your role")).toHaveLength(1);
  expect(container.querySelector("form, button, input, select")).toBeNull();
});

it("a card has the menu of its role and its KPIs", async () => {
  await show("founder");
  const lead = screen.getByRole("region", { name: "Team Lead" });
  expect(lead).toHaveTextContent(
    /Overview, Inbox.*and the page of their own department/,
  );
  expect(lead).toHaveTextContent(
    "Department task closure, and those of the department",
  );
  expect(screen.getByRole("region", { name: "Finance" })).toHaveTextContent(
    "None of its own",
  );
  cleanup();
  loadRoleKpis.mockResolvedValue(null);
  await show("founder");
  expect(screen.getByRole("region", { name: "Team Lead" })).toHaveTextContent(
    "Could not be loaded",
  );
});

it("axe finds nothing", async () => {
  const { container } = await show("founder");
  expect(await axeFindings(container)).toEqual([]);
});
