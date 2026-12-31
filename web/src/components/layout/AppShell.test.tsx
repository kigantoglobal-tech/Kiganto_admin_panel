import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { navForRole } from "@/lib/nav";
import { AppShell, isPaletteShortcut } from "./AppShell";
import { stubMatchMedia } from "./testing";

const address = vi.hoisted(() => ({
  path: "/",
  search: "",
  replace: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => address.path,
  useSearchParams: () => new URLSearchParams(address.search),
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: address.replace,
  }),
}));
vi.mock("./search-action", () => ({
  searchRecords: async () => ({ status: "ok", results: [] }),
}));

const person = {
  name: "Harish Test",
  roleLabel: "Account Manager",
  initials: "HT",
  email: "harish.test@kigantoglobal.test",
};

beforeAll(() => {
  stubMatchMedia(false);
});
afterEach(cleanup);

function renderShell() {
  render(
    <AppShell entries={navForRole("account_manager")} person={person}>
      <h1>Page</h1>
    </AppShell>,
  );
}

describe("AppShell", () => {
  it("frames the page with the sidebar, the top bar and the bottom bar", () => {
    renderShell();
    expect(screen.getByRole("main")).toContainElement(
      screen.getByRole("heading", { level: 1, name: "Page" }),
    );
    expect(
      screen.getByRole("navigation", { name: "Main" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Quick links" }),
    ).toBeInTheDocument();
    const header = screen.getByRole("banner");
    expect(within(header).getByText("Harish Test")).toBeInTheDocument();
    expect(within(header).getByText("Account Manager")).toBeInTheDocument();
    expect(
      within(header).getByRole("button", {
        name: "HT, account menu for Harish Test",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Skip to content" }),
    ).toHaveAttribute("href", "#main");
  });

  it("shows the way back above a record, inside the page, and none on a list", () => {
    try {
      address.path = "/tasks/KG-1091";
      renderShell();
      const way = within(screen.getByRole("main")).getByRole("navigation", {
        name: "Breadcrumb",
      });
      expect(within(way).getByRole("link", { name: "Tasks" })).toHaveAttribute(
        "href",
        "/tasks",
      );
      expect(way).toHaveTextContent("KG-1091");
      cleanup();
      address.path = "/tasks";
      renderShell();
      expect(
        screen.queryByRole("navigation", { name: "Breadcrumb" }),
      ).toBeNull();
    } finally {
      address.path = "/";
    }
  });

  it("goes through the top bar, then the menu, then the page with the keyboard", () => {
    renderShell();
    const order = [
      screen.getByRole("link", { name: "Skip to content" }),
      screen.getByRole("banner"),
      screen.getByRole("navigation", { name: "Main" }),
      screen.getByRole("main"),
      screen.getByRole("navigation", { name: "Quick links" }),
    ];
    for (const [at, element] of order.slice(1).entries())
      expect(
        order[at].compareDocumentPosition(element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
  });

  it("opens the palette with Ctrl+K or ⌘K and with the Search button", async () => {
    renderShell();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(
      await screen.findByRole("dialog", { name: "Search" }),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "K", metaKey: true });
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(
      await screen.findByRole("dialog", { name: "Search" }),
    ).toBeInTheDocument();
  });

  it("/?tour=1 (Get started) opens the list of pages, and closing it clears the address", async () => {
    address.search = "tour=1";
    try {
      renderShell();
      const dialog = await screen.findByRole("dialog", { name: "Search" });
      // Every page of this role, before anything is typed.
      for (const page of ["Overview", "Brands", "Tasks"])
        expect(
          within(dialog).getByRole("option", { name: new RegExp(page) }),
        ).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "k", ctrlKey: true });
      expect(address.replace).toHaveBeenCalledWith("/", { scroll: false });
    } finally {
      address.search = "";
    }
  });

  it("names each control starting with the text it shows (WCAG 2.5.3)", () => {
    renderShell();
    // One home link on every screen, in the top bar, starting with its "K".
    const home = within(screen.getByRole("banner")).getByRole("link", {
      name: "K, Kiganto OS home",
    });
    expect(home).toHaveAttribute("href", "/");
    expect(home).not.toHaveAttribute("aria-label");
    expect(home).toHaveTextContent("K, Kiganto OS home");

    const account = screen.getByRole("button", {
      name: "HT, account menu for Harish Test",
    });
    expect(account).toHaveTextContent("HT");

    // Named by its own text; the shortcut hint is hidden from screen readers.
    const search = screen.getByRole("button", { name: "Search" });
    expect(search).not.toHaveAttribute("aria-label");
    expect(search).toHaveAttribute("aria-keyshortcuts", "Control+K Meta+K");
    expect(search.querySelector("kbd")).toHaveAttribute("aria-hidden", "true");
  });

  it("takes only the plain shortcut", () => {
    const key = (init: KeyboardEventInit) =>
      isPaletteShortcut(new KeyboardEvent("keydown", init));
    expect(key({ key: "k", ctrlKey: true })).toBe(true);
    expect(key({ key: "k", metaKey: true })).toBe(true);
    expect(key({ key: "k" })).toBe(false);
    expect(key({ key: "k", ctrlKey: true, shiftKey: true })).toBe(false);
    expect(key({ key: "j", ctrlKey: true })).toBe(false);
  });
});
