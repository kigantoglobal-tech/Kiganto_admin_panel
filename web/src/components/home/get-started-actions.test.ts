import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { setStepDone, skipStep } from "./get-started-actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const calls: unknown[][] = [];
let result: { data: unknown; error: { code: string } | null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      const chain = {
        update: (value: unknown) => {
          calls.push(["update", value]);
          return chain;
        },
        eq: (...args: unknown[]) => {
          calls.push(["eq", ...args]);
          return chain;
        },
        select: () => Promise.resolve(result),
      };
      return chain;
    },
  }),
}));

const STEP = "d0000000-0000-4000-8000-000000000001";
const ME = "a0000000-0000-4000-8000-000000000001";

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("employee", "social_media"));
  result = { data: [{ id: STEP }], error: null };
});

describe("get-started actions", () => {
  it("check the session first", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(setStepDone(STEP, true)).rejects.toThrow("NEXT_REDIRECT");
    await expect(skipStep(STEP, "later")).rejects.toThrow("NEXT_REDIRECT");
    expect(calls).toEqual([]);
  });

  it("tick and untick only the person's own step", async () => {
    await expect(setStepDone(STEP, false)).resolves.toEqual({ ok: true });
    expect(calls).toEqual([
      ["from", "person_setup_steps"],
      ["update", { done_at: null }],
      ["eq", "id", STEP],
      ["eq", "person_id", ME],
    ]);
  });

  it("skip needs a reason", async () => {
    expect((await skipStep(STEP, "   ")).ok).toBe(false);
    expect(calls).toEqual([]);
    await expect(skipStep(STEP, " Not needed ")).resolves.toEqual({ ok: true });
    expect(calls[1]).toEqual(["update", { skipped_reason: "Not needed" }]);
  });

  it("the database's refusal is plain words", async () => {
    result = { data: null, error: { code: "42501" } };
    await expect(setStepDone(STEP, true)).resolves.toEqual({
      ok: false,
      message: "This step cannot be changed by hand.",
    });
    result = { data: [], error: null };
    await expect(setStepDone(STEP, true)).resolves.toEqual({
      ok: false,
      message: "That step was not found.",
    });
  });
});
