import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_ROLES, flattenNav, navForRole } from "@/lib/nav";
import { Sidebar } from "./Sidebar";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

function sidebarHrefs() {
  const nav = screen.getByRole("navigation", { name: "Main" });
  return within(nav)
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"));
}

beforeEach(() => {
  pathname = "/";
  document.documentElement.removeAttribute("data-sidebar");
  window.localStorage.clear();
});
afterEach(cleanup);

describe("Sidebar", () => {
  it.each(APP_ROLES)(
    "shows a %s exactly the modules nav.ts gives the role, in order",
    (role) => {
      const entries = navForRole(role);
      render(<Sidebar entries={entries} />);
      expect(sidebarHrefs()).toEqual(flattenNav(entries).map((l) => l.href));
    },
  );

  it.each(["team_lead", "employee"] as const)(
    "shows a %s in social media their department's pages",
    (role) => {
      const entries = navForRole(role, { department: "social_media" });
      render(<Sidebar entries={entries} />);
      const hrefs = sidebarHrefs();
      expect(hrefs).toEqual(flattenNav(entries).map((l) => l.href));
      expect(hrefs).toContain("/agency/content");
      expect(hrefs).not.toContain("/agency/ads");
    },
  );

  it("never shows a Portal Admin business modules", () => {
    render(<Sidebar entries={navForRole("portal_admin")} />);
    const hrefs = sidebarHrefs();
    for (const href of ["/brands", "/sales", "/tasks", "/billing", "/kpis"])
      expect(hrefs).not.toContain(href);
    expect(hrefs).toContain("/admin/audit");
  });

  it("names the groups and marks the current page", () => {
    pathname = "/brands/demo-foods";
    render(<Sidebar entries={navForRole("founder")} />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Brands" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "Home" })).not.toHaveAttribute(
      "aria-current",
    );
    expect(within(nav).getByRole("list", { name: "Work" })).toBeInTheDocument();
    expect(
      within(nav).getByRole("list", { name: "Admin" }),
    ).toBeInTheDocument();
  });

  it("folds to icons and back, and keeps the choice on this device", async () => {
    render(<Sidebar entries={navForRole("founder")} />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(document.documentElement).toHaveAttribute(
      "data-sidebar",
      "collapsed",
    );
    expect(window.localStorage.getItem("kos-sidebar")).toBe("collapsed");
    // Labels stay for screen readers when folded.
    expect(screen.getByRole("link", { name: "Brands" })).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: "Expand sidebar" }),
    );
    expect(document.documentElement).not.toHaveAttribute("data-sidebar");
    expect(window.localStorage.getItem("kos-sidebar")).toBeNull();
  });
});
