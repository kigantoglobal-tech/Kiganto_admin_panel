import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { flattenNav, navForRole } from "@/lib/nav";
import { MobileNav, quickLinks } from "./MobileNav";
import { stubMatchMedia } from "./testing";

vi.mock("next/navigation", () => ({ usePathname: () => "/tasks" }));
let unread: number | null = null;
vi.mock("@/components/notifications", () => ({
  useUnreadCount: () => unread,
}));

const person = {
  name: "Jai Test",
  roleLabel: "Employee",
  initials: "JT",
  email: "jai.test@kigantoglobal.test",
};

beforeAll(() => {
  stubMatchMedia(false);
});
afterEach(cleanup);

describe("quickLinks", () => {
  it("are Overview, Inbox, Tasks and Update for a role that has them", () => {
    expect(
      quickLinks(navForRole("employee")).map((l) => [l.label, l.href]),
    ).toEqual([
      ["Overview", "/"],
      ["Inbox", "/inbox"],
      ["Tasks", "/tasks"],
      ["Update", "/updates"],
    ]);
  });

  it("leave out what the role does not have", () => {
    expect(quickLinks(navForRole("portal_admin")).map((l) => l.href)).toEqual([
      "/",
      "/inbox",
      "/tasks",
    ]);
  });
});

describe("MobileNav", () => {
  it("marks the current page and opens every page of the role under More", async () => {
    const entries = navForRole("team_lead", { department: "social_media" });
    render(<MobileNav entries={entries} person={person} />);
    const bar = screen.getByRole("navigation", { name: "Quick links" });
    expect(within(bar).getByRole("link", { name: "Tasks" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    fireEvent.click(within(bar).getByRole("button", { name: "More" }));
    const sheet = await screen.findByRole("dialog", { name: "All pages" });
    const hrefs = within(sheet)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual([
      ...flattenNav(entries).map((l) => l.href),
      "/settings",
    ]);
    expect(
      within(sheet).getByRole("button", { name: "Sign out" }),
    ).toBeInTheDocument();
  });
});

describe("the branches on a phone", () => {
  it("stand in the list with their squares, the parts under Kiganto Agency", async () => {
    render(<MobileNav entries={navForRole("founder")} person={person} />);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const sheet = within(
      await screen.findByRole("dialog", { name: "All pages" }),
    );
    const parts = within(sheet.getByRole("list", { name: "Kiganto Agency" }));
    expect(parts.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Social media",
      "Performance ads",
      "Meta Ads",
      "Google Ads",
      "SEO",
      "Influencers",
    ]);
    expect(
      [...document.querySelectorAll("[role=dialog] [data-branch]")].map(
        (mark) => mark.parentElement?.textContent,
      ),
    ).toEqual([
      "Kiganto Agency",
      "Kiganto Studio",
      "Kiganto AI",
      "Kiganto Tech",
    ]);
  });
});

describe("MobileNav Inbox unread count (P1-T19 review I-6)", () => {
  it("shows the count on Inbox, in its name", () => {
    unread = 3;
    render(<MobileNav entries={navForRole("employee")} person={person} />);
    const bar = screen.getByRole("navigation", { name: "Quick links" });
    expect(
      within(bar).getByRole("link", { name: "Inbox 3 unread" }),
    ).toHaveAttribute("href", "/inbox");
    expect(bar.querySelector('[data-unread="3"]')).not.toBeNull();
  });

  it("says 100+ from 100", () => {
    unread = 140;
    render(<MobileNav entries={navForRole("employee")} person={person} />);
    expect(
      screen.getByRole("link", { name: "Inbox 100+ unread" }),
    ).toBeInTheDocument();
  });

  it("shows nothing while the count is unknown or 0, never a 0 (G-10)", () => {
    for (const value of [null, 0]) {
      unread = value;
      render(<MobileNav entries={navForRole("employee")} person={person} />);
      const bar = screen.getByRole("navigation", { name: "Quick links" });
      expect(
        within(bar).getByRole("link", { name: "Inbox" }),
      ).toBeInTheDocument();
      expect(bar.querySelector("[data-unread]")).toBeNull();
      cleanup();
    }
    unread = null;
  });
});
