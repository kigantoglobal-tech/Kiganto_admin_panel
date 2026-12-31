import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import {
  GetStarted,
  isStepLink,
  type SetupStepRow,
  stepProgress,
} from "./GetStarted";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./get-started-actions", () => ({
  setStepDone: vi.fn(),
  skipStep: vi.fn(),
}));

let answer: { data: SetupStepRow[] | null; error: { code: string } | null };
const calls: unknown[][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      const chain = {
        select: () => chain,
        eq: (...args: unknown[]) => {
          calls.push(["eq", ...args]);
          return chain;
        },
        order: (column: string) =>
          column === "step_code" ? Promise.resolve(answer) : chain,
      };
      return chain;
    },
  }),
}));

function step(over: Partial<SetupStepRow>): SetupStepRow {
  return {
    id: "s0000000-0000-4000-8000-000000000001",
    step_code: "profile",
    label: "Complete your profile",
    link_path: "/settings",
    required: true,
    due_on: "2026-12-28",
    done_at: null,
    skipped_reason: null,
    ...over,
  };
}

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("employee", "social_media"));
});
afterEach(cleanup);

async function renderSteps(
  rows: SetupStepRow[] | null,
  error: { code: string } | null = null,
) {
  answer = { data: rows, error };
  const node = await GetStarted({ today: "2026-12-24" });
  if (node) render(node);
  return node;
}

describe("GetStarted (F27 row 8)", () => {
  it("reads only the person's own steps", async () => {
    await renderSteps([step({})]);
    expect(calls).toEqual([
      ["from", "person_setup_steps"],
      ["eq", "person_id", "a0000000-0000-4000-8000-000000000001"],
    ]);
  });

  it("lists the steps with links to the exact page, progress and due dates", async () => {
    await renderSteps([
      step({}),
      step({
        id: "s2",
        step_code: "first_update",
        label: "Write your first daily update",
        link_path: "/updates",
        due_on: "2026-12-22",
      }),
      step({
        id: "s3",
        step_code: "tour",
        label: "Take the tour",
        link_path: "/",
        required: false,
        done_at: "2026-12-24T05:00:00Z",
      }),
    ]);
    const section = screen.getByRole("region", { name: "Get started" });
    // One slim line that opens: the numbers of the page come first.
    expect(section.querySelector("details")).not.toHaveAttribute("open");
    expect(within(section).getByText("1 of 3 done")).toBeInTheDocument();
    expect(
      within(section).getByText("0 of 2 required steps done."),
    ).toBeInTheDocument();
    expect(
      within(section).getByRole("link", { name: "Complete your profile" }),
    ).toHaveAttribute("href", "/settings");
    expect(within(section).getByText(/Due Mon 28 Dec/)).toBeInTheDocument();
    expect(within(section).getByText(/Was due Tue 22 Dec/)).toBeInTheDocument();
    // The first daily update ticks itself: no button.
    expect(
      within(section).getByText("Ticks itself when done"),
    ).toBeInTheDocument();
    expect(
      within(section).queryByRole("button", {
        name: "Mark done: Write your first daily update",
      }),
    ).toBeNull();
    expect(
      within(section).getByRole("button", {
        name: "Mark done: Complete your profile",
      }),
    ).toBeInTheDocument();
    // A done step is not a link any more.
    expect(
      within(section).queryByRole("link", { name: "Take the tour" }),
    ).toBeNull();
  });

  it("never links outside the app, even if a bad path got through (P1-T19 I-5)", async () => {
    await renderSteps([step({ link_path: "javascript:alert(1)" })]);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Complete your profile")).toBeInTheDocument();
  });

  it("an optional step can be skipped; a required one cannot", async () => {
    await renderSteps([
      step({}),
      step({
        id: "s2",
        step_code: "calendar",
        label: "Connect your calendar",
        required: false,
      }),
    ]);
    expect(
      screen.getByRole("button", { name: 'Skip "Connect your calendar"' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: 'Skip "Complete your profile"' }),
    ).toBeNull();
  });

  it("is gone once every step is done or skipped, and when there are none", async () => {
    expect(
      await renderSteps([
        step({ done_at: "2026-12-24T05:00:00Z" }),
        step({ id: "s2", required: false, skipped_reason: "Not needed" }),
      ]),
    ).toBeNull();
    expect(await renderSteps([])).toBeNull();
  });

  it("says so when the steps cannot be read, never an empty list (G-10)", async () => {
    await renderSteps(null, { code: "500" });
    expect(
      screen.getByText(
        "Your get-started steps could not be loaded. Try again in a moment.",
      ),
    ).toBeInTheDocument();
  });
});

describe("pure parts", () => {
  it("stepProgress counts skipped required steps as closed", () => {
    expect(
      stepProgress([
        step({}),
        step({ id: "b", skipped_reason: "x" }),
        step({ id: "c", required: false }),
      ]),
    ).toEqual({
      required: 2,
      requiredDone: 1,
      open: 2,
      complete: false,
    });
  });

  it("isStepLink is the database's app-path rule", () => {
    expect(isStepLink("/settings?tab=notifications")).toBe(true);
    for (const bad of [
      "//x.example",
      "https://x.example",
      "settings",
      "/a b",
      "/javascript:x",
    ])
      expect(isStepLink(bad)).toBe(false);
  });
});
