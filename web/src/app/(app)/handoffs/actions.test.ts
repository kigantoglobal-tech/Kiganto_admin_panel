import { beforeEach, expect, it, vi } from "vitest";

const calls: unknown[][] = [];
let made: { data: unknown; error: unknown };
let asked: { ad_creative_id: string | null };
vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (...args: unknown[]) => {
      calls.push(args);
      return made;
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: asked, error: null }) }),
      }),
      update: (row: unknown) => {
        calls.push([table, row]);
        return {
          eq: () => ({
            select: async () => ({ data: [{ id: "h" }], error: null }),
          }),
        };
      },
    }),
  }),
}));

import { moveHandoff } from "./actions";

const H = "d0000000-0000-4000-8000-000000000001";
const P = "a0000000-0000-4000-8000-000000000010";
const send = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries({
    id: H,
    to: "accepted",
    assignee_id: P,
    due: "2027-03-01T18:30",
    title: "Film it",
    description: "",
    ...values,
  }))
    data.set(name, value);
  return moveHandoff({}, data);
};
beforeEach(() => {
  calls.length = 0;
  asked = { ad_creative_id: null };
  made = { data: [{ task_id: H, created: true }], error: null };
});

it("accepting for a person is one call, with the due time in India", async () => {
  expect(await send({})).toEqual({ saved: true });
  expect(calls).toEqual([
    [
      "accept_handoff",
      {
        p_handoff_id: H,
        p_assignee_id: P,
        p_due_at: "2027-03-01T13:00:00.000Z",
        p_title: "Film it",
        p_description: "",
      },
    ],
  ]);
});

it("accepting without a person still accepts; declining ignores the task", async () => {
  expect(await send({ assignee_id: "" })).toEqual({ saved: true });
  await send({ to: "declined", decline_reason: "Busy" });
  expect(calls).toEqual([
    ["handoffs", { status: "accepted" }],
    ["handoffs", { status: "declined", decline_reason: "Busy" }],
  ]);
});

it("says when there is a task already, and asks for a due time", async () => {
  made = { data: [{ task_id: H, created: false }], error: null };
  expect((await send({})).error).toMatch(/has a task already/);
  calls.length = 0;
  expect((await send({ due: "" })).fields).toHaveProperty("due");
  expect(calls).toEqual([]);
});

it("a request for a new ad is not marked done without the ad", async () => {
  expect(await send({ to: "done", notes_complete: "on" })).toEqual({
    saved: true,
  });
  expect(calls).toEqual([
    ["handoffs", { status: "done", notes_complete: true }],
  ]);
  calls.length = 0;
  asked = { ad_creative_id: H };
  expect((await send({ to: "done" })).error).toMatch(/Replacement delivered/);
  expect(calls).toEqual([]);
  // Accepting and declining it stay here.
  expect(await send({ assignee_id: "" })).toEqual({ saved: true });
});
