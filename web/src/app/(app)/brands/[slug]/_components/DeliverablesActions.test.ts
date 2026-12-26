import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { row?: unknown; where: unknown[][] }[] = [];
let result: { data: unknown; error: unknown };
const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const call: (typeof calls)[number] = { where: [["from", table]] };
      calls.push(call);
      const query = {
        update: (row: unknown) => {
          call.row = row;
          return query;
        },
        eq: (column: string, value: unknown) => {
          call.where.push(["eq", column, value]);
          return query;
        },
        is: (column: string, value: unknown) => {
          call.where.push(["is", column, value]);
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

import { correctDeliverable } from "./DeliverablesActions";

const ID = "76040000-0000-4000-8000-000000000001";
const send = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries({
    id: ID,
    correction_qty: "",
    correction_note: "",
    note: "",
    seen: "[null,null,null]",
    ...values,
  }))
    data.set(name, value);
  return correctDeliverable({}, data);
};

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset().mockResolvedValue({});
  result = {
    data: [
      { id: ID, correction_qty: 2, correction_note: "By hand", note: null },
    ],
    error: null,
  };
});

describe("correctDeliverable", () => {
  it("saves over the values that were seen, never the count, and returns the new version", async () => {
    const state = await send({
      correction_qty: " +2 ",
      correction_note: " By hand ",
      seen: JSON.stringify([-1, "Old", null]),
    });
    expect(requireMe).toHaveBeenCalled();
    expect(calls).toEqual([
      {
        row: { correction_qty: 2, correction_note: "By hand", note: null },
        where: [
          ["from", "monthly_deliverables"],
          ["eq", "id", ID],
          ["eq", "correction_qty", -1],
          ["eq", "correction_note", "Old"],
          ["is", "note", null],
        ],
      },
    ]);
    expect(state).toEqual({
      saved: true,
      stored: {
        id: ID,
        correction_qty: 2,
        correction_note: "By hand",
        note: null,
        version: '[2,"By hand",null]',
      },
    });
  });
  it.each(["0", ""])("%j takes the correction off", async (correction_qty) => {
    await send({ correction_qty });
    expect(calls[0].row).toMatchObject({ correction_qty: null });
  });
  it("needs a reason with a number, and a number with a reason", async () => {
    expect((await send({ correction_qty: "2" })).fields).toEqual({
      correction_note: "Say why the count is corrected.",
    });
    expect(
      Object.keys((await send({ correction_note: "By hand" })).fields ?? {}),
    ).toEqual(["correction_qty"]);
    expect(
      Object.keys(
        (await send({ correction_qty: "two", correction_note: "x" })).fields ??
          {},
      ),
    ).toEqual(["correction_qty"]);
    expect(calls).toHaveLength(0);
  });
  it("says so when someone else changed it, and keeps what was typed", async () => {
    result = { data: [], error: null };
    const state = await send({ note: "Client was late" });
    expect(state.stale).toBe(true);
    expect(state.values?.note).toBe("Client was late");
  });
});
