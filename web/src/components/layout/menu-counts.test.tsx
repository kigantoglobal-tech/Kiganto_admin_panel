import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NotificationsContext,
  type NotificationsContextValue,
} from "@/components/notifications/NotificationsProvider";
import { navForRole } from "@/lib/nav";
import { countByEntry, sumOf } from "./menu-counts";
import { MenuCountsProvider } from "./MenuCounts";
import { Sidebar } from "./Sidebar";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
const rpc = vi.fn();
vi.mock("@/lib/supabase/browser", () => ({ createClient: () => ({ rpc }) }));

const entries = navForRole("account_manager");

describe("countByEntry", () => {
  it("puts remarks and alerts under the entry of the page they are on", () => {
    const counts = countByEntry(
      [
        { place: "tasks", open_count: 2 },
        { place: "/tasks/KG-1", open_count: 1 },
        { place: "brand:demo-foods", open_count: 1 },
        { place: "/agency/ads/1", open_count: 4 },
        { place: "/", open_count: 1 },
      ],
      entries,
    );
    expect(Object.fromEntries(counts)).toEqual({
      "/tasks": 3,
      "/brands": 1,
      "/agency/ads": 4,
      "/": 1,
    });
  });

  it("puts what waits in Kiganto AI and in Kiganto Tech each under its own entry", () => {
    const founder = navForRole("founder");
    const counts = countByEntry(
      [
        { place: "ai", open_count: 2 },
        { place: "tech", open_count: 1 },
        { place: "/agency/seo", open_count: 3 },
        { place: "content", open_count: 1 },
        { place: "task:KG-1001", open_count: 1 },
        { place: "project:PRJ-0001", open_count: 1 },
      ],
      founder,
    );
    expect(Object.fromEntries(counts)).toEqual({
      "/ai": 2,
      "/tech": 1,
      "/agency/seo": 3,
      "/agency/content": 1,
      "/tasks": 1,
      "/projects": 1,
    });
    const agency = founder.find((entry) => entry.id === "agency");
    expect(sumOf(counts, agency && "items" in agency ? agency.items : [])).toBe(
      4,
    );
  });

  it("leaves out what has no entry in this menu, and the Inbox", () => {
    const counts = countByEntry(
      [
        { place: "hiring", open_count: 3 },
        { place: "/admin/integrations", open_count: 1 },
        { place: "/inbox", open_count: 1 },
        { place: "something_new", open_count: 1 },
      ],
      entries,
    );
    expect(counts.size).toBe(0);
  });
});

describe("the numbers in the menu", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    rpc.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const menu = (version: number, unread = 0) => (
    <NotificationsContext.Provider
      value={
        {
          version,
          rows: Array.from({ length: unread }, () => ({ read_at: null })),
          loaded: true,
        } as unknown as NotificationsContextValue
      }
    >
      <MenuCountsProvider entries={entries}>
        <Sidebar entries={entries} />
      </MenuCountsProvider>
    </NotificationsContext.Provider>
  );
  const settle = () => act(async () => vi.advanceTimersByTimeAsync(1000));

  it("one read for the whole menu, again at once when the Inbox count changes, and the last numbers stay when it fails", async () => {
    rpc.mockResolvedValue({
      data: [{ place: "tasks", open_count: 3 }],
      error: null,
    });
    const { rerender } = render(menu(1));
    await settle();
    expect(rpc).toHaveBeenCalledExactlyOnceWith("menu_counts");
    // The link keeps its plain name; the number is said beside it.
    const link = within(
      screen.getByRole("navigation", { name: "Main" }),
    ).getByRole("link", { name: "Tasks" });
    expect(link).toHaveTextContent("Tasks3");
    expect(link).toHaveAccessibleDescription("3 waiting for you");
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    rerender(menu(2, 1));
    await settle();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(link).toHaveAccessibleDescription("3 waiting for you");
  });

  it("a branch shows the sum of its parts, open and closed, and the parts their own", async () => {
    rpc.mockResolvedValue({
      data: [
        { place: "/agency/ads", open_count: 2 },
        { place: "content", open_count: 3 },
        { place: "studio", open_count: 1 },
      ],
      error: null,
    });
    render(menu(1));
    await settle();
    const nav = within(screen.getByRole("navigation", { name: "Main" }));
    const agency = nav.getByRole("button", { name: "Kiganto Agency" });
    expect(agency).toHaveTextContent("Kiganto Agency5");
    expect(agency).toHaveAccessibleDescription("5 waiting for you");
    expect(
      nav.getByRole("link", { name: "Social media" }),
    ).toHaveAccessibleDescription("3 waiting for you");
    expect(
      nav.getByRole("link", { name: "Kiganto Studio" }),
    ).toHaveAccessibleDescription("1 waiting for you");
    fireEvent.click(agency);
    expect(nav.queryByRole("link", { name: "Social media" })).toBeNull();
    expect(agency).toHaveAccessibleDescription("5 waiting for you");
  });

  it("without news every 5 minutes, not every minute", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const { rerender } = render(menu(1));
    await settle();
    // The notifications are read every minute.
    for (let minute = 1; minute <= 10; minute += 1) {
      await act(async () => vi.advanceTimersByTimeAsync(59_000));
      rerender(menu(1 + minute));
      await settle();
    }
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it("a read that failed is asked again with the next minute", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    rpc.mockResolvedValue({ data: [], error: null });
    const { rerender } = render(menu(1));
    await settle();
    rerender(menu(2));
    await settle();
    rerender(menu(3));
    await settle();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("shows nothing before the first answer, never a 0", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    render(menu(1));
    await settle();
    expect(document.querySelector("[data-waiting]")).toBeNull();
  });
});
