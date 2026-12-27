import { beforeEach, describe, expect, it, vi } from "vitest";
import { isWorkDayStatus } from "./work";

// P1-T26 round 2 (QA Q-1): the brand_work_lines call is typed and read
// column by column; the database's refusal and an unknown status are told
// apart from a good answer. Fictional ids (G-13).

vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => ({}) }));

const rpc = vi.fn();
/** A query builder whose every step returns itself and that resolves to no rows. */
function emptyQuery() {
  const query: Record<string, unknown> = {};
  for (const step of ["select", "eq", "order", "limit", "in"])
    query[step] = () => query;
  query.then = (resolve: (v: unknown) => unknown) =>
    Promise.resolve({ data: [], error: null }).then(resolve);
  return query;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (...args: unknown[]) => rpc(...args),
    from: () => emptyQuery(),
  }),
}));

const { loadBrandWork } = await import("./work-data");

const ROW = {
  person_id: "a0000000-0000-4000-8000-000000000010",
  person_name: "Jai T.",
  on_brand: true,
  day: "2026-12-22",
  status: "missing",
  line_id: null,
  task_id: null,
  task_key: null,
  task_title: null,
  task_hidden: false,
  hours: null,
};

beforeEach(() => rpc.mockReset());

describe("loadBrandWork", () => {
  it("calls brand_work_lines with the brand and the range", async () => {
    rpc.mockResolvedValue({ data: [ROW], error: null });
    const load = await loadBrandWork("b1", "2026-12-18", "2026-12-24");
    expect(rpc).toHaveBeenCalledWith("brand_work_lines", {
      p_brand_id: "b1",
      p_from: "2026-12-18",
      p_to: "2026-12-24",
    });
    expect(load.state).toBe("ok");
    if (load.state === "ok") expect(load.lines).toEqual([ROW]);
  });

  it("maps 42501 to no access and any other error to the error state", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect((await loadBrandWork("b1", "2026-12-18", "2026-12-24")).state).toBe(
      "no_access",
    );
    rpc.mockResolvedValue({ data: null, error: { code: "22023" } });
    expect((await loadBrandWork("b1", "2026-12-18", "2026-12-24")).state).toBe(
      "error",
    );
  });

  it("shows the error state for a status it does not know, never a guess", async () => {
    rpc.mockResolvedValue({ data: [{ ...ROW, status: "late" }], error: null });
    expect((await loadBrandWork("b1", "2026-12-18", "2026-12-24")).state).toBe(
      "error",
    );
  });
});

describe("isWorkDayStatus", () => {
  it("knows exactly the five statuses of brand_work_lines", () => {
    for (const s of ["submitted", "missing", "due", "not_due", "not_on_brand"])
      expect(isWorkDayStatus(s)).toBe(true);
    for (const s of ["late", "leave", "off", "", null, 1])
      expect(isWorkDayStatus(s)).toBe(false);
  });
});
