import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  axeFindings,
  namesWithoutTheirText,
} from "@/app/(app)/admin/axe-testing";
import { FilterBar } from "./FilterBar";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

beforeEach(() => {
  vi.useFakeTimers();
  replace.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const BRANDS = [
  { id: "b1", label: "Veda Naturals" },
  { id: "b2", label: "Urban Threads" },
];
const PERIODS = [
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
];

function Bar({
  q = null,
  brand = null,
  period = null,
  one = false,
  found,
}: {
  q?: string | null;
  brand?: string | null;
  period?: string | null;
  one?: boolean;
  found?: string;
}) {
  const brands = {
    name: "brand",
    label: "Brand",
    all: "All brands",
    options: BRANDS,
    value: brand,
  };
  return (
    <main>
      <FilterBar
        action="/tasks"
        label="Filter the tasks"
        keep={{ view: "team", sort: null }}
        search={{ label: "Search tasks", value: q }}
        filters={
          one
            ? [brands]
            : [
                brands,
                {
                  name: "period",
                  label: "Results of",
                  options: PERIODS,
                  value: period,
                  standard: "7d",
                },
              ]
        }
        found={found}
      >
        <button type="button">New task</button>
      </FilterBar>
    </main>
  );
}

const search = () => screen.getByRole<HTMLInputElement>("searchbox");
const type = (value: string) =>
  fireEvent.change(search(), { target: { value } });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("FilterBar", () => {
  it("searches by itself, once, a moment after the last letter, and keeps the view", () => {
    render(<Bar />);
    type("ur");
    wait(200);
    type(" urban threads ");
    wait(299);
    expect(replace).not.toHaveBeenCalled();
    wait(1);
    expect(replace.mock.calls).toEqual([
      ["/tasks?view=team&q=urban+threads", { scroll: false }],
    ]);
  });

  it("sends at once with Enter, and not a second time", () => {
    render(<Bar />);
    type("urban");
    fireEvent.submit(screen.getByRole("form", { name: "Filter the tasks" }));
    wait(1000);
    expect(replace).toHaveBeenCalledOnce();
  });

  it("puts two filters behind a button that counts them; the standing choice is not one", () => {
    const view = render(<Bar />);
    expect(screen.getByText("Filters")).toBeInTheDocument();
    expect(screen.queryByText("Clear filters")).toBeNull();
    fireEvent.change(screen.getByLabelText("Results of"), {
      target: { value: "30d" },
    });
    fireEvent.change(screen.getByLabelText("Brand"), {
      target: { value: "b2" },
    });
    expect(screen.getByText("Filters (2)")).toBeInTheDocument();
    wait(300);
    expect(replace.mock.calls).toEqual([
      ["/tasks?view=team&brand=b2&period=30d", { scroll: false }],
    ]);
    view.rerender(<Bar brand="b2" period="7d" />);
    expect(screen.getByText("Filters (1)")).toBeInTheDocument();
  });

  it("shows one filter beside the search", () => {
    render(<Bar one />);
    expect(screen.getByLabelText("Brand").closest("details")).toBeNull();
    expect(screen.queryByText("Filters")).toBeNull();
  });

  it("follows the address when a link or Back changes it", () => {
    const view = render(<Bar q="urban" brand="b1" />);
    expect(search()).toHaveValue("urban");
    view.rerender(<Bar q="veda" />);
    expect(search()).toHaveValue("veda");
    expect(screen.getByLabelText("Brand")).toHaveValue("");
  });

  it("an answer for the first letters does not take away what was typed since", () => {
    const view = render(<Bar />);
    type("urban ");
    wait(300);
    // The page answers with the trimmed word: the space before the next one stays.
    view.rerender(<Bar q="urban" />);
    expect(search()).toHaveValue("urban ");
    type("urban thr");
    view.rerender(<Bar q="urban" brand="b1" />);
    expect(search()).toHaveValue("urban thr");
  });

  it("clears everything but the view, and the focus stays in the form", () => {
    render(<Bar q="urban" brand="b1" period="30d" />);
    const clear = screen.getByRole("link", { name: "Clear filters" });
    expect(clear).toHaveAttribute("href", "/tasks?view=team");
    clear.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(clear);
    expect(search()).toHaveValue("");
    expect(search()).toHaveFocus();
    expect(screen.queryByText("Clear filters")).toBeNull();
  });

  it("closes the panel with Escape and when the focus or the pointer goes elsewhere", () => {
    render(<Bar />);
    const box = screen.getByText("Filters").closest("details")!;
    const brand = within(box).getByLabelText("Brand");
    box.open = true;
    fireEvent.keyDown(brand, { key: "Escape" });
    expect(box.open).toBe(false);
    expect(screen.getByText("Filters")).toHaveFocus();
    box.open = true;
    fireEvent.blur(brand, {
      relatedTarget: within(box).getByLabelText("Results of"),
    });
    expect(box.open).toBe(true);
    fireEvent.blur(brand, { relatedTarget: search() });
    expect(box.open).toBe(false);
    box.open = true;
    fireEvent.pointerDown(document.body);
    expect(box.open).toBe(false);
  });

  it("says that it is at work, then how many there are", () => {
    const view = render(<Bar found="12 tasks" />);
    expect(screen.getByRole("status")).toHaveTextContent("12 tasks");
    type("urban");
    expect(screen.getByRole("status")).toHaveTextContent("Updating");
    wait(300);
    view.rerender(<Bar q="urban" found="2 tasks" />);
    expect(screen.getByRole("status")).toHaveTextContent("2 tasks");
  });

  it("works without script: a GET form with everything in it and a button", () => {
    const page = new DOMParser().parseFromString(
      renderToStaticMarkup(<Bar q="urban" brand="b2" />),
      "text/html",
    );
    const form = page.querySelector("form")!;
    expect(form.getAttribute("method")).toBe("get");
    expect(form.getAttribute("action")).toBe("/tasks");
    expect([...new FormData(form)]).toEqual([
      ["view", "team"],
      ["q", "urban"],
      ["brand", "b2"],
      ["period", "7d"],
    ]);
    expect(form.querySelector("noscript")!.innerHTML).toContain(
      "Apply filters",
    );
  });

  it("has names for everything", async () => {
    vi.useRealTimers();
    const { container } = render(<Bar q="urban" brand="b1" found="1 task" />);
    container.querySelector("details")!.open = true;
    expect(await axeFindings(container)).toEqual([]);
    expect(namesWithoutTheirText(container)).toEqual([]);
  });
});
