import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flattenNav, navForRole } from "@/lib/nav";
import {
  CommandPalette,
  paletteActions,
  SEARCH_DEBOUNCE_MS,
} from "./CommandPalette";
import type { SearchResponse } from "./search-results";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const searchRecords = vi.fn<(query: unknown) => Promise<SearchResponse>>();
vi.mock("./search-action", () => ({
  searchRecords: (query: unknown) => searchRecords(query),
}));

const pages = flattenNav(navForRole("account_manager"));

const found: SearchResponse = {
  status: "ok",
  results: [
    {
      kind: "brand",
      id: "d0000000-0000-4000-8000-000000000004",
      ref: "mock-motors",
      label: "Mock Motors",
      detail: "Pune",
      status: "active",
      href: "/brands/mock-motors",
    },
    {
      kind: "task",
      id: "e0000000-0000-4000-8000-000000000017",
      ref: "KG-1017",
      label: "Escalation call with Mock Motors",
      detail: "KG-1017",
      status: "blocked",
      href: "/tasks/KG-1017",
    },
  ],
};

function renderPalette(onOpenChange = vi.fn()) {
  render(<CommandPalette open onOpenChange={onOpenChange} pages={pages} />);
  return { input: screen.getByRole("combobox"), onOpenChange };
}

async function typeAndWait(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  await act(async () => {
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  push.mockReset();
  searchRecords.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CommandPalette", () => {
  it("lists the person's pages, and only those, before anything is typed", () => {
    renderPalette();
    const list = screen.getByRole("listbox", { name: "Results" });
    expect(
      within(list)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(pages.map((p) => p.label));
    expect(searchRecords).not.toHaveBeenCalled();
  });

  it("finds Social media by the name of its page, the content calendar", () => {
    const { input } = renderPalette();
    fireEvent.change(input, { target: { value: "content" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      expect.stringMatching(/^Social media.*Content calendar$/),
    ]);
  });

  it("filters pages at once and asks the server only from 2 letters, after a pause", async () => {
    searchRecords.mockResolvedValue({ status: "ok", results: [] });
    const { input } = renderPalette();
    await typeAndWait(input, "b");
    expect(searchRecords).not.toHaveBeenCalled();
    const withB = pages
      .filter((page) => page.label.toLowerCase().includes("b"))
      .map((page) => page.label);
    expect(withB).toContain("Brands");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(
      withB,
    );
    fireEvent.change(input, { target: { value: "bi" } });
    fireEvent.change(input, { target: { value: "bil" } });
    await act(async () => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
    });
    expect(searchRecords).toHaveBeenCalledTimes(1);
    expect(searchRecords).toHaveBeenCalledWith("bil");
  });

  it("shows brands and tasks from the search, grouped, with their status in words", async () => {
    searchRecords.mockResolvedValue(found);
    const { input } = renderPalette();
    await typeAndWait(input, "mock");
    const brands = screen.getByRole("group", { name: "Brands" });
    expect(within(brands).getByRole("option")).toHaveTextContent("Mock Motors");
    expect(within(brands).getByRole("option")).toHaveTextContent("Active");
    const tasks = screen.getByRole("group", { name: "Tasks" });
    expect(within(tasks).getByRole("option")).toHaveTextContent("KG-1017");
    expect(within(tasks).getByRole("option")).toHaveTextContent("Blocked");
    expect(screen.getByRole("status")).toHaveTextContent("2 records found.");
  });

  it("moves with the arrow keys and opens the record with Enter", async () => {
    searchRecords.mockResolvedValue(found);
    const { input, onOpenChange } = renderPalette();
    await typeAndWait(input, "mock");
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute("aria-activedescendant", options[1].id);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/tasks/KG-1017");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("ignores an answer that arrives after a newer query", async () => {
    let answerOld: (value: SearchResponse) => void = () => undefined;
    searchRecords
      .mockImplementationOnce(
        () => new Promise((resolve) => (answerOld = resolve)),
      )
      .mockResolvedValueOnce({ status: "ok", results: [] });
    const { input } = renderPalette();
    await typeAndWait(input, "mock");
    await typeAndWait(input, "zz");
    await act(async () => answerOld(found));
    expect(screen.queryByRole("group", { name: "Brands" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Nothing found for “zz”.",
    );
  });

  it("says so plainly when the search does not work", async () => {
    searchRecords.mockResolvedValue({ status: "error" });
    const { input } = renderPalette();
    await typeAndWait(input, "mock");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Search did not work this time.",
    );
  });

  it("offers what each role can do", () => {
    const labels = (role: Parameters<typeof paletteActions>[0]) =>
      paletteActions(role, vi.fn()).map((action) => action.label);
    const everyone = ["New remark on this page", "Go to inbox"];
    expect(labels(null)).toEqual([]);
    expect(labels("employee")).toEqual([
      "New task",
      "Write daily update",
      ...everyone,
      "Keyboard shortcuts",
    ]);
    expect(labels("sales_head")[0]).toBe("New task");
    // HR files no task; the Business Head and the Founder owe no update.
    expect(labels("hr")).toEqual([
      "Write daily update",
      ...everyone,
      "New joiner",
      "Keyboard shortcuts",
    ]);
    for (const role of ["business_head", "founder"] as const)
      expect(labels(role)).toEqual([
        "New task",
        ...everyone,
        "New joiner",
        "Keyboard shortcuts",
      ]);
    expect(labels("portal_admin")).toEqual([...everyone, "Keyboard shortcuts"]);
  });

  it("does what an action says: opens a page, or does it here", async () => {
    const listShortcuts = vi.fn();
    render(
      <CommandPalette
        open
        onOpenChange={vi.fn()}
        pages={flattenNav(navForRole("hr"))}
        actions={paletteActions("hr", listShortcuts)}
      />,
    );
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "joiner" } });
    const option = screen.getByRole("option", { name: /New joiner/ });
    fireEvent.click(option);
    expect(push).toHaveBeenCalledWith("/people?joiner=new");
    // This page has no remarks, so it is not offered.
    fireEvent.change(input, { target: { value: "remark" } });
    expect(screen.queryByRole("option", { name: /New remark/ })).toBeNull();
    push.mockClear();
    fireEvent.change(input, { target: { value: "shortcuts" } });
    fireEvent.click(screen.getByRole("option", { name: /Keyboard/ }));
    await vi.waitFor(() => expect(listShortcuts).toHaveBeenCalledOnce());
    expect(push).not.toHaveBeenCalled();
  });
});
