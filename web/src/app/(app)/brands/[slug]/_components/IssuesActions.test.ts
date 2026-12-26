import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { op: string; row?: unknown; eq: [string, unknown][] }[] = [];
let result: { data: unknown; error: unknown };
const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      const call: (typeof calls)[number] = { op: "", eq: [] };
      calls.push(call);
      const query = {
        insert: (row: unknown) => {
          Object.assign(call, { op: "insert", row });
          return query;
        },
        update: (row: unknown) => {
          Object.assign(call, { op: "update", row });
          return query;
        },
        eq: (column: string, value: unknown) => {
          call.eq.push([column, value]);
          return query;
        },
        select: () => query,
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve(result).then(resolve),
      };
      return query;
    },
  }),
}));

import { editIssue, logIssue, moveIssue } from "./IssuesActions";

const BRAND = "b0000000-0000-4000-8000-000000000001";
const ISSUE = "77000000-0000-4000-8000-000000000001";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
};

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset().mockResolvedValue({});
  result = { data: [{ id: ISSUE }], error: null };
});

describe("logIssue", () => {
  const good = {
    brand_id: BRAND,
    summary: "  Wrong price  ",
    severity: "high",
    raised_on: "2027-01-04T10:00",
    channel: "",
    owner_id: "",
    department_id: "",
  };
  it("sends India time as UTC, blanks as missing, and no due time", async () => {
    expect(await logIssue({}, form(good))).toEqual({ saved: true });
    expect(calls[0].row).toEqual({
      brand_id: BRAND,
      summary: "Wrong price",
      severity: "high",
      raised_on: "2027-01-04T04:30:00.000Z",
      channel: null,
      owner_id: null,
      department_id: null,
    });
  });
  it("keeps what was typed when a field is wrong, and sends nothing", async () => {
    const state = await logIssue(
      {},
      form({ ...good, summary: " ", raised_on: "soon" }),
    );
    expect(Object.keys(state.fields ?? {}).sort()).toEqual([
      "raised_on",
      "summary",
    ]);
    expect(state.values?.severity).toBe("high");
    expect(calls).toHaveLength(0);
  });
  it("checks the session first", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(logIssue({}, form(good))).rejects.toThrow("NEXT_REDIRECT");
    expect(calls).toHaveLength(0);
  });
});

describe("moveIssue", () => {
  it("moves only from the status the person saw", async () => {
    expect(
      await moveIssue(
        {},
        form({ id: ISSUE, from: "responded", to: "resolved" }),
      ),
    ).toEqual({ saved: true });
    expect(calls[0]).toEqual({
      op: "update",
      row: { status: "resolved" },
      eq: [
        ["id", ISSUE],
        ["status", "responded"],
      ],
    });
  });
  it("says so when nothing was changed", async () => {
    result = { data: [], error: null };
    const state = await moveIssue(
      {},
      form({
        id: ISSUE,
        from: "open",
        to: "responded",
        responded_at: "2027-01-04T10:00",
      }),
    );
    expect(state.saved).toBeUndefined();
    expect(state.error).toMatch(/^Nothing was saved/);
  });
});

describe("editIssue", () => {
  const SEEN = "2027-01-04T04:30:00.123456+00:00";
  const edit = {
    id: ISSUE,
    updated_at: SEEN,
    summary: "x",
    owner_id: BRAND,
    department_id: "",
  };
  it("saves only on the version the person saw, so an old page puts nothing back", async () => {
    await editIssue({}, form(edit));
    expect(calls[0].eq).toEqual([
      ["id", ISSUE],
      ["updated_at", SEEN],
    ]);
    result = { data: [], error: null };
    const state = await editIssue({}, form(edit));
    expect(state.error).toMatch(/^Nothing was saved: the issue changed/);
    expect(state.values).toEqual(edit);
  });
  it("returns the version it made, for the form that stays open", async () => {
    const made = "2027-01-04T06:00:00.000001+00:00";
    result = { data: [{ id: ISSUE, updated_at: made }], error: null };
    expect(await editIssue({}, form(edit))).toEqual({
      saved: true,
      updated_at: made,
    });
  });
  it("saves nothing without that version", async () => {
    expect(
      (await editIssue({}, form({ ...edit, updated_at: "" }))).saved,
    ).toBeUndefined();
    expect(calls).toHaveLength(0);
  });
  it("leaves the severity out when the form does not show it", async () => {
    await editIssue({}, form(edit));
    expect(calls[0].row).toEqual({
      summary: "x",
      owner_id: BRAND,
      department_id: null,
    });
  });
});
