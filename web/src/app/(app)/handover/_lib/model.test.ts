import { describe, expect, it } from "vitest";
import {
  assign,
  countText,
  type HandoverSection,
  handOverSchema,
  keyOf,
  movesOf,
  openTotal,
  planText,
  stop,
} from "./model";

const id = (n: number) =>
  `40900000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const section = (
  kind: string,
  how: HandoverSection["how"],
  ids: number[],
  over: Partial<HandoverSection> = {},
): HandoverSection => ({
  kind,
  how,
  one: kind,
  many: `${kind}s`,
  total: ids.length,
  roles: null,
  who: "The Team Lead.",
  records: ids.map((n) => ({
    id: id(n),
    label: `${kind} ${n}`,
    detail: null,
    link: null,
  })),
  ...over,
});
const sections = [
  section("task", "set", [1, 2]),
  section("brand", "set", [3], { roles: ["account_manager"] }),
  section("cover", "end", [4]),
  section("leave", "follow", [5]),
];
const all = new Set(
  sections.flatMap((s) => s.records.map((r) => keyOf(s.kind, r.id))),
);
const LEAD = { id: id(90), name: "Ravi T.", role: "team_lead" as const };
const MANAGER = {
  id: id(91),
  name: "Meera T.",
  role: "account_manager" as const,
};

describe("a hand-over plan", () => {
  it("gives the ticked ones, leaves out what the role does not take, and only ends covers", () => {
    const first = assign({}, all, sections, LEAD);
    expect(first.set).toBe(3);
    expect(first.left).toEqual([{ kind: "brand", count: 1 }]);
    const both = assign(
      first.plan,
      new Set([keyOf("brand", id(3)), keyOf("task", id(2))]),
      sections,
      MANAGER,
    );
    expect(both.left).toEqual([]);
    expect(movesOf(both.plan, sections)).toEqual([
      { kind: "task", id: id(1), to: LEAD.id },
      { kind: "task", id: id(2), to: MANAGER.id },
      { kind: "brand", id: id(3), to: MANAGER.id },
      { kind: "cover", id: id(4), to: null },
    ]);
  });

  it("without a receiver only the covers are set", () => {
    const done = assign({}, all, sections, null);
    expect(movesOf(done.plan, sections)).toEqual([
      { kind: "cover", id: id(4), to: null },
    ]);
    expect(done.left).toEqual([
      { kind: "task", count: 2 },
      { kind: "brand", count: 1 },
    ]);
  });

  it("drops what is no longer on the page", () => {
    const { plan } = assign({}, all, sections, LEAD);
    const later = [section("task", "set", [2])];
    expect(movesOf(plan, later)).toEqual([
      { kind: "task", id: id(2), to: LEAD.id },
    ]);
  });

  it("says who gets what", () => {
    const { plan } = assign({}, all, sections, LEAD);
    expect(planText(movesOf(plan, sections), sections, [LEAD])).toEqual([
      { who: "Ravi T.", what: "2 tasks" },
      { who: "Ends today", what: "1 cover" },
    ]);
  });

  it("counts what needs a new owner, and says one or many", () => {
    expect(openTotal(sections)).toBe(3);
    expect(countText(1, sections[0]!)).toBe("1 task");
  });

  it("ends a sentence with one full stop", () => {
    expect([stop("It moves"), stop("It moves."), stop("Really? ")]).toEqual([
      "It moves.",
      "It moves.",
      "Really?",
    ]);
  });

  it("tells an interview that is called off from a cover that ends", () => {
    const interviews = section("interview", "end", [6]);
    const moves = [
      { kind: "interview", id: id(6), to: null },
      { kind: "cover", id: id(4), to: null },
    ];
    expect(planText(moves, [interviews, ...sections], [])).toEqual([
      { who: "Called off, to be booked again", what: "1 interview" },
      { who: "Ends today", what: "1 cover" },
    ]);
  });

  it("sends only ids, a known shape and at most 100 moves", () => {
    const move = { kind: "task", id: id(1), to: id(90) };
    const ok = { person: id(9), moves: [move], check: true };
    expect(handOverSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { ...ok, person: "x" },
      { ...ok, moves: [] },
      { ...ok, moves: [{ ...move, kind: "task; drop" }] },
      { ...ok, moves: [{ ...move, to: "Ravi" }] },
      { ...ok, moves: Array(101).fill(move) },
    ])
      expect(handOverSchema.safeParse(bad).success).toBe(false);
  });
});
