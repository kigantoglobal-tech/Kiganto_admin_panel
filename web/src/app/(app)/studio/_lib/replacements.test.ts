import { beforeEach, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { loadReplacements } from "./data";

const requireMe = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-me", () => ({ requireMe }));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc }),
}));

const rows = [{ handoff_id: "h1" }, { handoff_id: "h2" }];
let may: { data: string[] | null; error: unknown };
beforeEach(() => {
  requireMe.mockResolvedValue(meFor("team_lead", "studio"));
  may = { data: ["h2"], error: null };
  rpc
    .mockReset()
    .mockImplementation(async (name: string) =>
      name === "ad_replacements" ? { data: rows, error: null } : may,
    );
});

it("asks once which requests the person may move on", async () => {
  expect((await loadReplacements())?.map((row) => row.may)).toEqual([
    false,
    true,
  ]);
  expect(rpc.mock.calls.slice(1)).toEqual([
    ["handoffs_to_move", { p_ids: ["h1", "h2"] }],
  ]);
});

it("does not know when that failed, and does not ask for who only reads", async () => {
  may = { data: null, error: { message: "down" } };
  expect((await loadReplacements())?.map((row) => row.may)).toEqual([
    null,
    null,
  ]);
  rpc.mockClear();
  requireMe.mockResolvedValue(meFor("employee", "studio"));
  expect((await loadReplacements())?.map((row) => row.may)).toEqual([
    false,
    false,
  ]);
  expect(rpc).toHaveBeenCalledTimes(1);
});
