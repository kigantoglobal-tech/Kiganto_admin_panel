import { beforeEach, expect, it, vi } from "vitest";

// Fictional (G-13).
const rows = [
  {
    id: "h1",
    ad_creative_id: "ad1",
    brand_id: "b1",
    brand: { id: "b1", slug: "demo", name: "Demo Foods" },
    from_department: { id: "d1", name: "Performance ads", lead: null },
    to_department: { id: "d2", name: "Studio", lead: null },
    due_on: "2027-03-01",
  },
  { id: "h2", ad_creative_id: "ad2", brand_id: null },
  { id: "h3", ad_creative_id: null, brand_id: null },
];
let found: unknown[];
const calls: unknown[][] = [];
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => ({ person: { id: "me" }, department: null }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (...args: unknown[]) => ({
      in: async (_: string, ids: string[]) => {
        calls.push([...args, ids]);
        return { data: [{ handoff_id: "h1", ad_name: "Soup reel" }] };
      },
    }),
    from: () => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "in", "eq", "is", "order", "limit"])
        query[step] = () => query;
      query.maybeSingle = async () => ({ data: found[0] ?? null, error: null });
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve({ data: found, error: null }).then(resolve);
      return query;
    },
  }),
}));
const { adAsked, loadHandoff, loadHandoffs, loadHandoffTaskStart } =
  await import("./HandoffData");

beforeEach(() => {
  found = rows;
  calls.length = 0;
});

it("names the ads the person may read, in one call, also of closed handoffs", async () => {
  const list = await loadHandoffs({ status: "all", side: "all" });
  expect(list?.map((row) => adAsked(row.ad))).toEqual([
    "Replace the ad Soup reel",
    "Replace an ad",
    null,
  ]);
  expect(calls).toEqual([["ad_replacements", { p_open: false }, ["h1", "h2"]]]);
  calls.length = 0;
  found = [rows[2]];
  await loadHandoffs({ status: "all", side: "all" });
  expect(calls).toEqual([]);
});

it("the task it becomes starts with the ad in its title", async () => {
  const row = await loadHandoff("h1");
  if (!row || row === "error") throw new Error("no row");
  found = [];
  expect((await loadHandoffTaskStart(row))?.title).toBe(
    "Replace the ad Soup reel for Demo Foods",
  );
  expect((await loadHandoffTaskStart({ ...row, ad: null }))?.title).toBe(
    "Handoff from Performance ads for Demo Foods",
  );
});
