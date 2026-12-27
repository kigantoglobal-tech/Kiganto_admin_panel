import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { cancelImport, loadProblems } from "./actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));

// A stand-in for the PostgREST query builder: records the calls, answers `result`.
const calls: [string, ...unknown[]][] = [];
let result: { data: unknown; error: { code: string } | null };
function builder() {
  const chain: Record<string, (...args: unknown[]) => unknown> = {};
  for (const name of ["update", "eq", "select"]) {
    chain[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return name === "select" && calls.some(([n]) => n === "update")
        ? Promise.resolve(result)
        : chain;
    };
  }
  chain.maybeSingle = () => Promise.resolve(result);
  return chain;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      return builder();
    },
  }),
}));

const ID = "d0000000-0000-4000-8000-000000000001";

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("finance", "finance"));
  revalidatePath.mockReset();
  result = { data: [{ id: ID }], error: null };
});

describe("cancelImport", () => {
  it("sets status cancelled on that import, as the person, and refreshes the page", async () => {
    await expect(cancelImport(ID)).resolves.toEqual({ ok: true });
    expect(calls).toEqual([
      ["from", "imports"],
      ["update", { status: "cancelled" }],
      ["eq", "id", ID],
      ["select", "id"],
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/imports");
  });

  it("checks the session before anything (P1-T08 L-1)", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(cancelImport(ID)).rejects.toThrow("NEXT_REDIRECT /login");
    expect(calls).toEqual([]);
  });

  it("says not cancellable when the database refuses (42501) or no row matched", async () => {
    result = { data: null, error: { code: "42501" } };
    await expect(cancelImport(ID)).resolves.toEqual({
      ok: false,
      reason: "not_cancellable",
    });
    result = { data: [], error: null };
    await expect(cancelImport(ID)).resolves.toEqual({
      ok: false,
      reason: "not_cancellable",
    });
    result = { data: null, error: { code: "57014" } };
    await expect(cancelImport(ID)).resolves.toEqual({
      ok: false,
      reason: "error",
    });
  });

  it("refuses an id that is not a uuid without a query", async () => {
    await expect(cancelImport("1; drop")).resolves.toEqual({
      ok: false,
      reason: "not_cancellable",
    });
    expect(calls).toEqual([]);
  });
});

describe("loadProblems", () => {
  it("reads one import's problems as stored", async () => {
    result = {
      data: {
        errors: [
          {
            row: 3,
            column: "joined_on",
            message: "must be a date as YYYY-MM-DD",
          },
        ],
      },
      error: null,
    };
    await expect(loadProblems(ID)).resolves.toEqual({
      ok: true,
      problems: [
        {
          row: 3,
          column: "joined_on",
          message: "must be a date as YYYY-MM-DD",
        },
      ],
    });
  });

  it("is not ok when the import is not visible or the shape is wrong", async () => {
    result = { data: null, error: null };
    await expect(loadProblems(ID)).resolves.toEqual({ ok: false });
    result = { data: { errors: [{ row: "x" }] }, error: null };
    await expect(loadProblems(ID)).resolves.toEqual({ ok: false });
  });
});
