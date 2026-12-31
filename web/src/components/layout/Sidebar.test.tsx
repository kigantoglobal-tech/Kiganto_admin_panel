import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_ROLES, flattenNav, navForRole } from "@/lib/nav";
import { BranchPage } from "./branch-page";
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

/** Opens the "More" lines, which are closed until somebody needs them. */
function openMore() {
  for (const more of screen.queryAllByRole("button", { name: /^More in/ }))
    if (more.getAttribute("aria-expanded") === "false") fireEvent.click(more);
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
      openMore();
      expect(sidebarHrefs()).toEqual(flattenNav(entries).map((l) => l.href));
    },
  );

  it.each(["team_lead", "employee"] as const)(
    "shows a %s in social media their department's pages",
    (role) => {
      const entries = navForRole(role, { department: "social_media" });
      render(<Sidebar entries={entries} />);
      openMore();
      const hrefs = sidebarHrefs();
      expect(hrefs).toEqual(flattenNav(entries).map((l) => l.href));
      expect(hrefs).toContain("/agency/content");
      expect(hrefs).not.toContain("/agency/ads");
    },
  );

  it("never shows a Portal Admin business modules", () => {
    render(<Sidebar entries={navForRole("portal_admin")} />);
    expect(screen.queryByRole("button", { name: /^More in/ })).toBeNull();
    const hrefs = sidebarHrefs();
    // Tasks is My tasks for them (D9): their own assigned tasks only.
    for (const href of ["/brands", "/sales", "/projects", "/billing"])
      expect(hrefs).not.toContain(href);
    expect(hrefs).toContain("/admin/audit");
    // Their own five KPIs, counts only.
    expect(hrefs).toContain("/kpis");
  });

  it("names the groups and marks the current page", () => {
    pathname = "/brands/demo-foods";
    render(<Sidebar entries={navForRole("founder")} />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Brands" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      within(nav).getByRole("link", { name: "Overview" }),
    ).not.toHaveAttribute("aria-current");
    for (const name of ["Workspace", "Clients", "Management", "Admin"])
      expect(within(nav).getByRole("list", { name })).toBeInTheDocument();
  });

  it("keeps the pages one needs least behind More, open where the page is", () => {
    const { unmount } = render(<Sidebar entries={navForRole("founder")} />);
    const more = () =>
      screen.getByRole("button", { name: "More in Workspace" });
    expect(more()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Projects" })).toBeNull();
    fireEvent.click(more());
    expect(
      within(screen.getByRole("list", { name: "More in Workspace" }))
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Projects", "Handoffs", "Blockers"]);
    unmount();
    pathname = "/projects/PRJ-0001";
    render(<Sidebar entries={navForRole("founder")} />);
    expect(screen.getByRole("link", { name: "Projects" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("button", { name: "More in Management" }),
    ).toHaveAttribute("aria-expanded", "false");
    // Closed by hand it stays closed, and says that the page is in it.
    fireEvent.click(more());
    expect(more()).toHaveAttribute("aria-current", "true");
  });

  it("gives every entry its coloured square, and puts Meta and Google under Performance ads", () => {
    pathname = "/agency/ads/meta";
    render(<Sidebar entries={navForRole("founder", { without: [] })} />);
    openMore();
    for (const link of screen.getAllByRole("link"))
      expect(
        link.querySelector("[data-mark], [data-branch]"),
        link.textContent ?? "",
      ).not.toBeNull();
    const meta = screen.getByRole("link", { name: "Meta Ads" });
    expect(meta).toHaveAttribute("aria-current", "page");
    expect(meta.querySelector("[data-mark]")).toHaveAttribute("data-small");
    expect(
      screen.getByRole("link", { name: "Performance ads" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("shows the four branches, each with its square, and opens Kiganto Agency to its four parts", () => {
    pathname = "/agency/seo";
    render(<Sidebar entries={navForRole("founder")} />);
    const nav = within(screen.getByRole("navigation", { name: "Main" }));
    expect(
      [...document.querySelectorAll("[data-branch]")].map((mark) => [
        mark.getAttribute("data-branch"),
        mark.closest("a, button")?.textContent,
      ]),
    ).toEqual([
      ["agency", "Kiganto Agency"],
      ["studio", "Kiganto Studio"],
      ["ai_studio", "Kiganto AI"],
      ["tech", "Kiganto Tech"],
    ]);
    const agency = nav.getByRole("button", { name: "Kiganto Agency" });
    expect(agency).toHaveAttribute("aria-expanded", "true");
    const parts = nav.getByRole("list", { name: "Kiganto Agency" });
    expect(agency).toHaveAttribute("aria-controls", parts.id);
    expect(
      within(parts)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([
      "Social media",
      "Performance ads",
      "Meta Ads",
      "Google Ads",
      "SEO",
      "Influencers",
    ]);
    expect(nav.getByRole("link", { name: "SEO" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(agency).not.toHaveAttribute("aria-current");
    // Closed, the branch itself says that the page is in it.
    fireEvent.click(agency);
    expect(agency).toHaveAttribute("aria-expanded", "false");
    expect(agency).toHaveAttribute("aria-current", "true");
    expect(nav.queryByRole("link", { name: "SEO" })).toBeNull();
  });

  it("marks Kiganto AI on a project of theirs, whose address is under /tech", () => {
    pathname = "/tech/projects/PRJ-0001";
    const entries = navForRole("operations_head");
    const marked = () =>
      document.querySelector('[aria-current="page"]')?.textContent;
    const { rerender } = render(
      <>
        <Sidebar entries={entries} />
        <BranchPage branch="ai_studio" />
      </>,
    );
    expect(marked()).toBe("Kiganto AI");
    rerender(
      <>
        <Sidebar entries={entries} />
        <BranchPage branch="tech" />
      </>,
    );
    expect(marked()).toBe("Kiganto Tech");
    // The page is left: only the address counts again.
    pathname = "/ai";
    rerender(<Sidebar entries={entries} />);
    expect(marked()).toBe("Kiganto AI");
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
