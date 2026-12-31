import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Change, changeText, loadLatestChanges } from "./latest-changes";
import { LatestChangesList } from "./LatestChanges";

const db = vi.hoisted(() => ({
  me: vi.fn(async () => ({})),
  rpc: vi.fn(),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: db.me }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: db.rpc }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const NOW = new Date("2026-12-28T10:12:00Z");
const issue: Change = {
  id: 1,
  at: "2026-12-28T10:10:00Z",
  actor: "Harish T.",
  what: "client_issues",
  how: "added",
  now_is: "open",
  records: 1,
  label: "Client issue of 28 Dec 2026",
  place: "Demo Foods",
  path: "/brands/demo-foods",
};

describe("changeText", () => {
  it("says it in plain words", () => {
    expect(changeText(issue)).toBe("added a client issue");
    const task = { ...issue, what: "tasks", now_is: "in_progress" };
    expect(changeText({ ...task, how: "moved" })).toBe(
      "moved a task to In progress",
    );
    expect(changeText({ ...task, how: "changed", records: 12 })).toBe(
      "changed 12 tasks",
    );
    expect(changeText({ ...task, how: "moved", now_is: null })).toBe(
      "changed a task",
    );
    expect(changeText({ ...issue, what: "daily_updates", how: "sent" })).toBe(
      "sent a daily update",
    );
  });
});

describe("the list", () => {
  it("shows who, what, where and when, with the way there", () => {
    render(
      <LatestChangesList
        now={NOW}
        changes={[
          issue,
          {
            ...issue,
            id: 2,
            at: "2026-12-27T05:00:00Z",
            actor: null,
            what: "brands",
            how: "moved",
            now_is: "red",
            place: null,
            path: null,
            label: "Demo Foods",
          },
        ]}
      />,
    );
    const [first, second] = within(
      screen.getByRole("list", { name: "Latest changes" }),
    ).getAllByRole("listitem");
    expect(first).toHaveTextContent(
      "Harish T. added a client issueClient issue of 28 Dec 2026 · Demo Foods3:40 pm",
    );
    expect(within(first!).getByRole("link")).toHaveAttribute(
      "href",
      "/brands/demo-foods",
    );
    expect(second).toHaveTextContent("The panel moved a brand to Red");
    expect(second).toHaveTextContent("Sun 27 Dec, 10:30 am");
    expect(within(second!).queryByRole("link")).toBeNull();
  });

  it("says when there is nothing, and when it could not be read", () => {
    const { rerender } = render(<LatestChangesList now={NOW} changes={[]} />);
    expect(
      screen.getByText("Nobody changed anything in the last 7 days."),
    ).toBeInTheDocument();
    rerender(<LatestChangesList now={NOW} changes={null} />);
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
  });
});

describe("loadLatestChanges", () => {
  it("asks who it is first, and gives null for an error or another shape", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    db.rpc.mockResolvedValueOnce({ data: [issue], error: null });
    expect(await loadLatestChanges()).toEqual([issue]);
    expect(db.me).toHaveBeenCalled();
    db.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    expect(await loadLatestChanges()).toBeNull();
    db.rpc.mockResolvedValueOnce({ data: [{ id: "x" }], error: null });
    expect(await loadLatestChanges()).toBeNull();
  });
});
