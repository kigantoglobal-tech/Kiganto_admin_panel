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
  it("are Home, Inbox, Tasks and Update for a role that has them", () => {
    expect(
      quickLinks(navForRole("employee")).map((l) => [l.label, l.href]),
    ).toEqual([
      ["Home", "/"],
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
