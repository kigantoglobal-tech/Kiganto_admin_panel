import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STALE } from "@/app/(app)/people/_lib/schema";
import { meFor } from "@/components/layout/testing";
import { APP_ROLES } from "@/lib/enums";
import { HolidayList } from "./_components/HolidayForms";
import type { Holiday } from "./_lib/model";
import { addHoliday, changeHoliday, removeHoliday } from "./actions";
import HolidaysPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

type Result = {
  data: unknown;
  error: { code: string; message?: string } | null;
};
const calls: [string, ...unknown[]][] = [];
let result: Result;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      const chain: Record<string, unknown> = {
        then: (done: (r: Result) => unknown) => done(result),
      };
      for (const name of ["insert", "update", "eq", "select", "order", "limit"])
        chain[name] = (...args: unknown[]) => {
          calls.push([name, ...args]);
          return chain;
        };
      return chain;
    },
    rpc: async (...args: unknown[]) => {
      calls.push(["rpc", ...args]);
      return result;
    },
  }),
}));

const ID = "72000000-0000-4000-8000-000000000001";
const SEEN = "2027-01-02T05:00:00.123456+00:00";
const row = (n: number, day: string, name: string): Holiday => ({
  id: `72000000-0000-4000-8000-00000000000${n}`,
  day,
  name,
  added_at: "2026-12-01T05:00:00+00:00",
  updated_at: SEEN,
});
const LIST = [
  row(1, "2027-01-26", "Republic Day"),
  row(2, "2027-03-22", "Holi"),
  row(3, "2027-12-25", "Christmas"),
  row(4, "2028-01-26", "Republic Day next year"),
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-22T04:00Z") });
  calls.length = 0;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("hr", "hr"));
  result = { data: LIST, error: null };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const open = async (params: Record<string, string> = {}) =>
  render(await HolidaysPage({ searchParams: Promise.resolve(params) }));
const days = () =>
  [...document.querySelectorAll("[data-holiday]")].map((li) =>
    li.getAttribute("data-holiday"),
  );

describe("the page", () => {
  it("checks the session before it reads anything", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(open()).rejects.toThrow("NEXT_REDIRECT /login");
    expect(calls).toEqual([]);
  });

  it.each(APP_ROLES.map((r) => [r]))("%s: who reads, who writes", async (r) => {
    requireMe.mockResolvedValue(meFor(r));
    const keeps = ["hr", "business_head", "founder"].includes(r);
    await open();
    expect(days()).toEqual(["2027-01-26", "2027-03-22", "2027-12-25"]);
    expect(screen.queryAllByText("Change or remove")).toHaveLength(
      keeps ? 2 : 0,
    );
    expect(screen.queryByRole("form", { name: "Add a holiday" }) !== null).toBe(
      keeps,
    );
    expect(screen.queryByRole("link", { name: "Imports" }) !== null).toBe(
      keeps,
    );
    const tabs = within(
      screen.getByRole("navigation", { name: "People tabs" }),
    );
    expect(tabs.getByRole("link", { name: "Holidays" })).toHaveAttribute(
      "aria-current",
    );
    expect(tabs.queryByRole("link", { name: "Joiners" }) !== null).toBe(
      ["hr", "founder", "business_head"].includes(r),
    );
  });

  it("shows one year; a passed holiday says so and cannot be changed", async () => {
    await open();
    const passed = document.querySelector('[data-holiday="2027-01-26"]');
    expect(passed).toHaveTextContent("Passed");
    expect(passed?.querySelector("form")).toBeNull();
    expect(
      document.querySelector('[data-holiday="2027-03-22"]'),
    ).toHaveTextContent("Today");
    cleanup();
    await open({ year: "2028" });
    expect(days()).toEqual(["2028-01-26"]);
    expect(
      screen
        .getByRole("navigation", { name: "Year" })
        .textContent?.match(/\d{4}/g),
    ).toEqual(["2027", "2028"]);
    cleanup();
    await open({ year: "1999" });
    expect(days()).toHaveLength(3);
  });

  it.each([
    ["2027-03-15T04:00:00+00:00", 1],
    ["2027-03-15T03:59:00+00:00", 0],
  ])(
    "HR removes a passed holiday for 7 days after adding it (added %s)",
    async (added_at, times) => {
      result = {
        data: [{ ...row(1, "2027-01-26", "By mistake"), added_at }],
        error: null,
      };
      await open();
      expect(screen.queryAllByText("Remove")).toHaveLength(times);
      expect(screen.queryByText("Change or remove")).toBeNull();
      expect(
        screen.queryByRole("form", { name: "Change By mistake" }),
      ).toBeNull();
      expect(
        screen.queryAllByRole("form", { name: "Remove By mistake" }),
      ).toHaveLength(times);
      expect(
        screen.queryAllByText(/Daily updates nobody sent that day show/),
      ).toHaveLength(times);
      cleanup();
      requireMe.mockResolvedValue(meFor("employee"));
      await open();
      expect(screen.queryByText("Remove")).toBeNull();
    },
  );

  it("says what a holiday changes, and that set due times stay", async () => {
    await open();
    expect(document.body).toHaveTextContent("no daily update is asked for");
    expect(document.body).toHaveTextContent(
      "Due times that are already set do not move when the list changes.",
    );
    expect(document.body).toHaveTextContent(
      "HR can take one off the list for 7 days after adding it",
    );
  });

  it("an empty year and a failed read are not the same", async () => {
    result = { data: [], error: null };
    await open();
    expect(document.body).toHaveTextContent("No holiday is recorded for 2027.");
    cleanup();
    result = { data: null, error: { code: "57014" } };
    await open();
    expect(document.body).toHaveTextContent("The holidays could not be loaded");
    expect(document.body).not.toHaveTextContent("No holiday is recorded");
  });
});

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
};
const sent = (name: string) => calls.filter(([n]) => n === name);

describe("the actions", () => {
  it.each([addHoliday, changeHoliday, removeHoliday])(
    "checks the session before anything (%o)",
    async (action) => {
      requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
      await expect(action({}, form({}))).rejects.toThrow("NEXT_REDIRECT");
      expect(calls).toEqual([]);
    },
  );

  it("adds a day, and keeps what was typed when it is refused", async () => {
    result = { data: null, error: null };
    expect(
      await addHoliday({}, form({ day: "2027-11-08", name: " Diwali " })),
    ).toEqual({ saved: true, message: "Added Diwali." });
    expect(sent("insert")).toEqual([
      ["insert", { day: "2027-11-08", name: "Diwali" }],
    ]);
    const typed = { day: "2027-02-30", name: "" };
    expect(await addHoliday({}, form(typed))).toEqual({
      fields: { day: "Pick the day.", name: "Give the holiday a name." },
      values: typed,
    });
    result = { data: null, error: { code: "23505", message: "secret detail" } };
    expect(
      (await addHoliday({}, form({ day: "2027-11-08", name: "D" }))).error,
    ).toBe("This day is on the list already.");
  });

  it("repeats only the database's own sentences", async () => {
    const add = () => addHoliday({}, form({ day: "2027-11-08", name: "D" }));
    result = {
      data: null,
      error: {
        code: "P0001",
        message: "This day is in an earlier year. Check the year.",
      },
    };
    expect((await add()).error).toBe(
      "This day is in an earlier year. Check the year.",
    );
    result = { data: null, error: { code: "XX000", message: "relation x" } };
    expect((await add()).error).toBe(
      "The change could not be saved. Try again in a moment.",
    );
    result = {
      data: null,
      error: { code: "42501", message: "row-level security" },
    };
    expect((await add()).error).toBe("You cannot make this change.");
  });

  it("changes only the version that was seen", async () => {
    const stored = { day: "2027-12-24", name: "C", updated_at: "later" };
    result = { data: [stored], error: null };
    const values = { id: ID, seen: SEEN, day: "2027-12-24", name: "C" };
    expect(await changeHoliday({}, form(values))).toEqual({
      saved: true,
      message: "Saved C.",
      stored,
    });
    expect(sent("eq")).toEqual([
      ["eq", "id", ID],
      ["eq", "updated_at", SEEN],
    ]);
    result = { data: [], error: null };
    expect(await changeHoliday({}, form(values))).toMatchObject({
      error: STALE,
      stale: true,
    });
  });

  it("removes through the database's own function", async () => {
    result = { data: null, error: null };
    expect(await removeHoliday({}, form({ id: ID, seen: SEEN }))).toEqual({
      saved: true,
    });
    expect(calls).toEqual([
      ["rpc", "remove_holiday", { p_id: ID, p_seen: SEEN }],
    ]);
    result = {
      data: null,
      error: {
        code: "P0001",
        message:
          "This holiday was changed or removed after you opened the page.",
      },
    };
    expect(await removeHoliday({}, form({ id: ID, seen: SEEN }))).toEqual({
      error: STALE,
      stale: true,
    });
    expect((await removeHoliday({}, form({ id: "x", seen: SEEN }))).error).toBe(
      "Open the page again.",
    );
  });
});

describe("the list", () => {
  const list = (rows: Holiday[]) => (
    <HolidayList
      rows={rows}
      today="2027-03-22"
      now={Date.parse("2027-03-22T04:00Z")}
      canChange
    />
  );

  it("an open form keeps the version its fields were filled from", async () => {
    const { rerender } = render(list([row(3, "2027-12-25", "Christmas")]));
    const change = screen.getByRole("form", { name: "Change Christmas" });
    fireEvent.change(within(change).getByLabelText("Name"), {
      target: { value: "Mine" },
    });
    // Someone else changed it, and the page was read again.
    rerender(list([{ ...row(3, "2027-12-25", "Xmas"), updated_at: "newer" }]));
    result = { data: [], error: null };
    fireEvent.click(within(change).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent("update")).toHaveLength(1));
    expect(sent("eq")).toContainEqual(["eq", "updated_at", SEEN]);
    fireEvent.click(
      await screen.findByRole("button", { name: "Load the new values" }),
    );
    expect(
      within(screen.getByRole("form", { name: "Change Xmas" })).getByLabelText(
        "Name",
      ),
    ).toHaveValue("Xmas");
  });

  it("says what was removed after its row is gone", async () => {
    const { rerender } = render(list([row(3, "2027-12-25", "Christmas")]));
    result = { data: null, error: null };
    fireEvent.click(
      screen.getByRole("button", { name: "Remove from the list: Christmas" }),
    );
    await screen.findByText(
      "Removed Christmas. It counts as a working day again.",
    );
    rerender(list([]));
    expect(document.activeElement).toHaveTextContent("Removed Christmas.");
  });
});
