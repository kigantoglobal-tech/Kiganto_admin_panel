import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filtersOf, viewHref } from "./model";
import { SavedViews } from "./SavedViews";

const viewer = vi.hoisted(() => ({ role: "employee" }));
vi.mock("@/components/threads/PopoverProvider", () => ({
  useThreadsOptional: () => ({ viewer: { personId: "me", ...viewer } }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

type Answer = { data: unknown; error: { code?: string } | null };
const db = vi.hoisted(() => ({
  rows: [] as unknown[],
  insert: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@/lib/supabase/browser", () => ({
  createClient: () => ({
    from: () => {
      const chain = (answer: () => Answer) => {
        const link: Record<string, unknown> = {
          then: (ok: (value: Answer) => void) => ok(answer()),
        };
        for (const name of ["eq", "is", "order", "limit", "select"])
          link[name] = () => link;
        return link;
      };
      return {
        select: () => chain(() => ({ data: db.rows, error: null })),
        insert: (row: unknown) => chain(() => db.insert(row)),
        update: (row: unknown) => chain(() => db.update(row)),
      };
    },
  }),
}));

const MINE = {
  id: "v1",
  person_id: "me",
  name: "Festive work",
  filters: { view: "team", brand: "b1" },
  shared: false,
};
const THEIRS = {
  id: "v2",
  person_id: "lead",
  name: "Our reviews",
  filters: { view: "review" },
  shared: true,
};

beforeEach(() => {
  viewer.role = "employee";
  db.rows = [THEIRS, MINE];
  db.insert.mockReset().mockReturnValue({ data: null, error: null });
  db.update.mockReset().mockReturnValue({ data: [{ id: "v1" }], error: null });
  window.history.replaceState(null, "", "/tasks?view=team&brand=b1&thread=x");
});
afterEach(cleanup);

async function open() {
  render(<SavedViews page="tasks" />);
  fireEvent.click(screen.getByRole("button", { name: "Saved views" }));
  await screen.findByText("Festive work");
}

describe("what a view keeps", () => {
  it("only the filters of its page, and only short plain texts", () => {
    expect(
      filtersOf("tasks", new URLSearchParams("view=team&thread=x&brand=")),
    ).toEqual({ view: "team" });
    expect(
      viewHref("ads", {
        platform: "meta",
        href: "https://evil.test",
        show: "x".repeat(200),
        brand: { a: 1 } as unknown as string,
      }),
    ).toBe("/agency/ads?platform=meta");
    expect(filtersOf("content", { view: "week", day: "2026-12-27" })).toEqual({
      view: "week",
    });
  });
});

describe("Saved views", () => {
  it("opens my own and the shared ones, mine first, and only mine can be changed", async () => {
    await open();
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(["/tasks?view=team&brand=b1", "/tasks?view=review"]);
    expect(
      screen.getByRole("link", { name: /Festive work.*on now/ }),
    ).toBeVisible();
    expect(screen.getByText("Shared by a colleague")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Rename Festive work" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Rename Our reviews" }),
    ).toBeNull();
  });

  it("saves the filters of now; a refused name stays in the field with the reason", async () => {
    await open();
    const field = screen.getByRole("textbox", { name: "Save this view as" });
    db.insert.mockReturnValueOnce({ data: null, error: { code: "23505" } });
    fireEvent.change(field, { target: { value: " Festive work " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText(/already have a view called Festive work/),
    ).toBeVisible();
    expect(field).toHaveValue(" Festive work ");
    fireEvent.change(field, { target: { value: "Reels" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved as Reels.")).toBeVisible();
    expect(db.insert).toHaveBeenLastCalledWith({
      person_id: "me",
      page_key: "tasks",
      name: "Reels",
      filters: { view: "team", brand: "b1" },
    });
    expect(field).toHaveValue("");
  });

  it("offers sharing only to who may share", async () => {
    await open();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Share/ })).toBeNull();
    cleanup();
    viewer.role = "team_lead";
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Share Festive work" }));
    await waitFor(() =>
      expect(db.update).toHaveBeenCalledExactlyOnceWith({ shared: true }),
    );
  });

  it("asks before it takes one away, and deletes nothing", async () => {
    await open();
    fireEvent.click(
      screen.getByRole("button", { name: "Take away Festive work" }),
    );
    expect(db.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Yes, take away" }));
    await screen.findByText("Festive work was taken away.");
    expect(db.update).toHaveBeenCalledExactlyOnceWith({
      removed_at: expect.any(String),
    });
  });

  it("says so when the view was changed somewhere else", async () => {
    await open();
    db.update.mockReturnValue({ data: [], error: null });
    fireEvent.click(
      screen.getByRole("button", { name: "Rename Festive work" }),
    );
    const field = screen.getByRole("textbox", {
      name: "New name for Festive work",
    });
    fireEvent.change(field, { target: { value: "Diwali" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(await screen.findByText(/was changed somewhere else/)).toBeVisible();
    expect(field).toHaveValue("Diwali");
  });
});
