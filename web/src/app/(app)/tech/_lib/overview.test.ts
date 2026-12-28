// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { loadRowRights, otherBranch, type TechProjectRow } from "./data";
import {
  daysWaited,
  liveValue,
  nextProjectStep,
  waitsForApproval,
} from "./overview";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const rpc = vi.fn();
let found: Record<string, object> = {};
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq", "in"]) query[step] = () => query;
      query.maybeSingle = async () => ({ data: found[table] ?? null });
      return query;
    },
    rpc: (name: string, args: { p_project_ids: string[] }) =>
      rpc(args.p_project_ids, name),
  }),
}));

const row = (id: string, change: Partial<TechProjectRow> = {}) =>
  ({
    id,
    status: "build",
    approved_at: null,
    needs_approval: false,
    department_id: "d",
    unit_id: "u",
    brand_id: "b",
    ...change,
  }) as TechProjectRow;

beforeEach(() => {
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("team_lead", "tech"));
  rpc.mockReset();
  rpc.mockResolvedValue({ data: [], error: null });
});

describe("what a row offers", () => {
  const next = (change: Partial<TechProjectRow>) =>
    nextProjectStep(row("p", change));

  it("is one step forward, and none past the approval", () => {
    expect(next({ status: "proposal_drafting" })).toBeNull();
    expect(next({ status: "awaiting_approval" })).toBeNull();
    expect(
      next({ status: "awaiting_approval", approved_at: "2026-12-24T06:00Z" }),
    ).toBe("proposal_sent");
    expect(next({ status: "proposal_sent" })).toBe("planning");
    expect(next({ status: "planning" })).toBe("build");
    expect(next({ status: "planning", needs_approval: true })).toBeNull();
    expect(next({ status: "live" })).toBeNull();
    expect(next({ status: "on_hold" })).toBeNull();
  });

  it("asks once for the projects of one department, unit and brand, and for each that waits", async () => {
    rpc.mockImplementation(async (ids: string[]) => ({
      data: ids.map((id) => ({
        project_id: id,
        can_edit: id !== "other",
        can_decide: id === "wait",
      })),
      error: null,
    }));
    const rights = await loadRowRights([
      row("one"),
      row("two"),
      row("done", { status: "done", brand_id: "x" }),
      row("other", { brand_id: "c" }),
      row("wait", { status: "awaiting_approval" }),
      row("wait2", { status: "awaiting_approval", brand_id: "c" }),
    ]);
    expect(rpc.mock.calls).toEqual([
      [["wait", "wait2"], "tech_projects_rights"],
    ]);
    expect(rights!.get("two")).toEqual({ edit: true, decide: false });
    expect(rights!.get("wait")).toEqual({ edit: true, decide: true });
    expect(rights!.get("wait2")).toEqual({ edit: true, decide: false });
    // Nothing to press, so nothing asked, and nothing offered.
    expect(rights!.get("done")).toEqual({ edit: false, decide: false });
  });

  it("is not known when one answer is missing", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    expect(await loadRowRights([row("one")])).toBeNull();
  });

  it("needs no question for the Founder and the Business Head", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    const rights = await loadRowRights([
      row("one"),
      row("wait", { status: "awaiting_approval" }),
    ]);
    expect(rpc).not.toHaveBeenCalled();
    expect(rights!.get("one")).toEqual({ edit: true, decide: false });
    expect(rights!.get("wait")).toEqual({ edit: true, decide: true });
  });
});

describe("an address of one branch that is about the other", () => {
  const asked = { project: "PRJ-1", thread: null };
  it("is known by its project, or by the page its remark is on", async () => {
    found = { projects: { unit: { code: "ai_studio" } } };
    expect(await otherBranch("tech", asked)).toBe("ai_studio");
    expect(await otherBranch("ai_studio", asked)).toBeNull();
    found = { threads: { page_key: "ai" } };
    expect(await otherBranch("tech", { project: null, thread: "t" })).toBe(
      "ai_studio",
    );
    expect(
      await otherBranch("ai_studio", { project: null, thread: "t" }),
    ).toBeNull();
    // Not theirs to read, or of neither: the page stays, with an empty list.
    found = {};
    expect(await otherBranch("tech", { ...asked, thread: "t" })).toBeNull();
  });
});

describe("waiting", () => {
  it("counts days in India, and ends with the approval", () => {
    // 27 Dec, 01:00 in India.
    expect(daysWaited("2026-12-26T19:30:00Z", "2026-12-28")).toBe(1);
    expect(daysWaited(null, "2026-12-28")).toBeNull();
    expect(
      waitsForApproval({ status: "awaiting_approval", approved_at: "x" }),
    ).toBe(false);
  });
});

describe("the value of what is live", () => {
  const live = [
    row("a", { status: "live" }),
    row("b", { status: "live" }),
    row("c", { status: "live" }),
    row("d"),
  ];
  it.each([
    [
      [
        ["a", 100],
        ["b", 200],
        ["c", 300],
        ["d", 900],
      ],
      { value: "₹6" },
    ],
    [
      [
        ["a", 10_000],
        ["b", null],
      ],
      { value: "₹100", note: "1 without a value, 1 not shown to you" },
    ],
    [[["a", null]], { words: "No value recorded" }],
    [[], { words: "Not shown" }],
  ] as [[string, number | null][], object][])("%j", (values, text) => {
    expect(liveValue(live, new Map(values))).toEqual(text);
  });
  it("is not 0 when nothing is live", () => {
    expect(liveValue([row("d")], new Map())).toEqual({ words: "None live" });
  });
});
