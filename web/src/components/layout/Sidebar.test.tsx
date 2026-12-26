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
let unread: number | null = null;
vi.mock("@/components/notifications", () => ({
  useUnreadCount: () => unread,
}));

function sidebarHrefs() {
  const nav = screen.getByRole("navigation", { name: "Main" });
  return within(nav)
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"));
}

beforeEach(() => {
  pathname = "/";
  unread = null;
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
    // Tasks is My tasks for them (D9): their own assigned tasks only.
    for (const href of ["/brands", "/sales", "/projects", "/billing", "/kpis"])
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

describe("Inbox unread dot (P1-T19 with P1-T11's useUnreadCount)", () => {
  function inbox() {
    const nav = screen.getByRole("navigation", { name: "Main" });
    return within(nav).getByRole("link", { name: /^Inbox/ });
  }

  it.each([null, 0])(
    "shows nothing when the count is %s (G-10: unknown is never 0)",
    (count) => {
      unread = count;
      render(<Sidebar entries={navForRole("employee")} />);
      expect(inbox()).toHaveAccessibleName("Inbox");
      expect(document.querySelector("[data-unread]")).toBeNull();
    },
  );

  it("shows the count on Inbox only, named by its visible text", () => {
    unread = 3;
    render(<Sidebar entries={navForRole("employee")} />);
    expect(inbox()).toHaveAccessibleName("Inbox 3 unread");
    expect(document.querySelectorAll("[data-unread]")).toHaveLength(1);
    expect(inbox().querySelector("[data-unread]")).toHaveAttribute(
      "data-unread",
      "3",
    );
  });

  it("reads 100+ at the hook's cap", () => {
    unread = 100;
    render(<Sidebar entries={navForRole("portal_admin")} />);
    expect(inbox()).toHaveAccessibleName("Inbox 100+ unread");
  });

  it("keeps the count in the title when folded", () => {
    unread = 2;
    document.documentElement.setAttribute("data-sidebar", "collapsed");
    render(<Sidebar entries={navForRole("employee")} />);
    expect(inbox()).toHaveAttribute("title", "Inbox, 2 unread");
  });
});
