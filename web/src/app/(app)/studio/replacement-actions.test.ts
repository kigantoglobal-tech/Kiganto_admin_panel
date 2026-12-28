import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => ({ role: "team_lead", person: { id: "me" } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const REQUEST = "e2e58000-0000-4000-8000-0000000000a1";
const ITEM = "e2e58000-0000-4000-8000-0000000000a2";
const asked = {
  id: REQUEST,
  status: "accepted",
  brand_id: "b1",
  task_id: null,
  from_department_id: "ads",
  to_department_id: "studio",
  requested_by: "someone",
  accepted_by: "me",
  accepted_at: "2026-12-28T06:00:00Z",
  ad_creative_id: "ad1",
};
let request: object | null;
let item: object | null;
let may: boolean;
let refused: { code: string; message: string } | null;
let closes: boolean;
const writes: [string, Record<string, unknown>][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async () => ({ data: may, error: null }),
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq"]) query[step] = () => query;
      query.maybeSingle = async () => ({
        data: table === "handoffs" ? request : item,
        error: null,
      });
      query.insert = async (row: Record<string, unknown>) => {
        writes.push(["insert", row]);
        return { error: refused };
      };
      query.update = (row: Record<string, unknown>) => {
        writes.push(["update", row]);
        return query;
      };
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve({
          data: closes ? [{ id: REQUEST }] : [],
          error: null,
        }).then(resolve);
      return query;
    },
  }),
}));
const { acceptReplacement, deliverReplacement } = await import("./actions");

const sent = (change: Record<string, string> = {}) => {
  const data = new FormData();
  for (const [name, value] of Object.entries({
    id: REQUEST,
    studio_item_id: ITEM,
    due_on: "2999-01-04",
    notes_complete: "on",
    ...change,
  }))
    data.set(name, value);
  return data;
};
const kinds = () => writes.map(([kind]) => kind);

beforeEach(() => {
  writes.length = 0;
  request = asked;
  item = { brand_id: "b1" };
  may = true;
  refused = null;
  closes = true;
});

describe("deliverReplacement", () => {
  it("hands the item to who asked, then closes the request", async () => {
    expect(await deliverReplacement({}, sent())).toEqual({ saved: true });
    expect(writes).toEqual([
      [
        "insert",
        {
          from_department_id: "studio",
          to_department_id: "ads",
          brand_id: "b1",
          due_on: "2999-01-04",
          requested_by: "me",
          status: "requested",
          studio_item_id: ITEM,
        },
      ],
      ["update", { status: "done", notes_complete: true }],
    ]);
  });

  it("does not close without an item, or with one of another brand", async () => {
    const none = await deliverReplacement({}, sent({ studio_item_id: "" }));
    expect(none.fields?.studio_item_id).toBe("Choose the finished item.");
    const past = await deliverReplacement({}, sent({ due_on: "2020-01-01" }));
    expect(past.fields?.due_on).toBe("Pick today or a later day.");
    item = { brand_id: "b2" };
    const other = await deliverReplacement({}, sent());
    expect(other.fields?.studio_item_id).toMatch(/same brand/);
    item = null;
    expect((await deliverReplacement({}, sent())).fields).toBeDefined();
    expect(writes).toEqual([]);
  });

  it("writes nothing when the request is not theirs to close, or closed already", async () => {
    may = false;
    expect((await deliverReplacement({}, sent())).error).toMatch(/not open/);
    may = true;
    for (const now of [
      null,
      { ...asked, status: "done" },
      { ...asked, ad_creative_id: null },
    ]) {
      request = now;
      expect((await deliverReplacement({}, sent())).error).toMatch(/not open/);
    }
    expect(writes).toEqual([]);
  });

  it("leaves the request open when the item is refused", async () => {
    refused = {
      code: "22023",
      message:
        "handoffs: hand over a studio item once it is delivered and its files are checked",
    };
    const answer = await deliverReplacement({}, sent());
    expect(answer.error).toMatch(/delivered and its files are checked/);
    expect(answer.values?.studio_item_id).toBe(ITEM);
    expect(kinds()).toEqual(["insert"]);
  });

  it("goes on after a first try that stopped half way", async () => {
    closes = false;
    expect((await deliverReplacement({}, sent())).error).toMatch(/Press again/);
    closes = true;
    refused = {
      code: "22023",
      message: "handoffs: this studio item is already handed to that team",
    };
    expect(await deliverReplacement({}, sent())).toEqual({ saved: true });
  });
});

describe("acceptReplacement", () => {
  it("only accepts: the status, and nothing else from the form", async () => {
    expect(await acceptReplacement({}, sent({ to: "done" }))).toEqual({
      saved: true,
    });
    expect(writes).toEqual([["update", { status: "accepted" }]]);
  });
});
