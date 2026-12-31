import { describe, expect, it } from "vitest";
import { decideSchema, raiseDecisionSchema } from "./schema";
import { decisionOverdue } from "../_components/DecisionTable";
import { blockerState } from "@/app/(app)/tasks/_components/BlockerData";
import {
  handoffState,
  type HandoffRow,
} from "@/app/(app)/tasks/_components/HandoffData";
import { decisionsAccess } from "./data";
import {
  ageText,
  daysBetween,
  registerErrorMessage,
  remarkKey,
} from "./registers";

describe("daysBetween and ageText", () => {
  it("counts calendar days, across a month end", () => {
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetween("2026-12-23", "2026-12-23")).toBe(0);
  });
  it("reads the age in IST days", () => {
    const now = new Date("2026-12-23T06:00:00Z");
    expect(ageText("2026-12-23T01:00:00Z", now)).toBe("Today");
    expect(ageText("2026-12-22T01:00:00Z", now)).toBe("1 day");
    // 20:00 UTC on the 20th is the 21st in IST.
    expect(ageText("2026-12-20T20:00:00Z", now)).toBe("2 days");
  });
});

describe("blockerState (P1-T13 blocker_unowned: owner, next action, review date)", () => {
  const base = {
    status: "open" as const,
    owner: null,
    next_action: null,
    review_on: null,
    required_by: null,
    created_at: "2026-12-20T05:00:00Z",
    resolved_at: null,
  };
  it("names what is missing on an open blocker", () => {
    expect(blockerState(base, "2026-12-23")).toEqual({
      missing: ["owner", "next action", "review date"],
      overdue: false,
      reviewDue: false,
      ageDays: 3,
    });
  });
  it("is on track once owned, with a next step and a later review", () => {
    const s = blockerState(
      {
        ...base,
        owner: { id: "a", name: "Isha T." },
        next_action: "Chase",
        review_on: "2026-12-24",
      },
      "2026-12-23",
    );
    expect(s.missing).toEqual([]);
    expect(s.reviewDue).toBe(false);
  });
  it("is overdue past its needed-by date, and a blank next action counts as missing", () => {
    const s = blockerState(
      {
        ...base,
        next_action: "  ",
        required_by: "2026-12-22",
        review_on: "2026-12-23",
      },
      "2026-12-23",
    );
    expect(s.overdue).toBe(true);
    expect(s.reviewDue).toBe(true);
    expect(s.missing).toEqual(["owner", "next action"]);
  });
  it("asks nothing of a resolved blocker, and its age stops at resolution", () => {
    const s = blockerState(
      {
        ...base,
        status: "resolved",
        required_by: "2026-12-01",
        resolved_at: "2026-12-21T05:00:00Z",
      },
      "2026-12-23",
    );
    expect(s).toEqual({
      missing: [],
      overdue: false,
      reviewDue: false,
      ageDays: 1,
    });
  });
});

describe("handoffState", () => {
  const row = {
    status: "requested",
    due_on: "2026-12-22",
    accepted_by: null,
    to_department: { id: "d", name: "Studio", lead: null },
  } as unknown as HandoffRow;
  it("waits on the receiving Team Lead, and says when none is named", () => {
    expect(handoffState(row, "2026-12-23")).toEqual({
      overdue: true,
      waitingAcceptance: true,
      nextOwner: "Studio Team Lead (none named)",
    });
  });
  it("names the Head of Sales where they answer and no lead is named (Q-50)", () => {
    const ops = {
      ...row,
      salesHead: true,
      to_department: { id: "o", name: "Sales operations", lead: null },
    } as HandoffRow;
    expect(handoffState(ops, "2026-12-22").nextOwner).toBe("Head of Sales");
  });
  it("is closed when done, never overdue", () => {
    const s = handoffState(
      { ...row, status: "done" } as HandoffRow,
      "2026-12-23",
    );
    expect(s.overdue).toBe(false);
    expect(s.nextOwner).toBe("Nobody: closed");
  });
});

describe("decisions", () => {
  it("opens the register for Team Leads and above; the top decides", () => {
    expect(decisionsAccess("founder")).toBe("decide");
    expect(decisionsAccess("business_head")).toBe("decide");
    expect(decisionsAccess("account_manager")).toBe("raise");
    expect(decisionsAccess("team_lead")).toBe("raise");
    expect(decisionsAccess("employee")).toBe("none");
    expect(decisionsAccess("portal_admin")).toBe("none");
  });
  it("is overdue only while open and past its needed-by date", () => {
    expect(
      decisionOverdue(
        { status: "open", required_by: "2026-12-22" },
        "2026-12-23",
      ),
    ).toBe(true);
    expect(
      decisionOverdue(
        { status: "decided", required_by: "2026-12-22" },
        "2026-12-23",
      ),
    ).toBe(false);
    expect(
      decisionOverdue(
        { status: "open", required_by: "2026-12-23" },
        "2026-12-23",
      ),
    ).toBe(false);
    // A deferred one waits until its new day, not for ever (S-21).
    expect(
      decisionOverdue(
        { status: "deferred", required_by: "2026-12-22" },
        "2026-12-23",
      ),
    ).toBe(true);
  });
  it("needs the decision text to decide, never a time", () => {
    const id = "a0000000-0000-4000-8000-000000000001";
    const seen = "v1";
    expect(
      decideSchema.safeParse({ id, seen, status: "decided", decision: " " })
        .success,
    ).toBe(false);
    const ok = decideSchema.safeParse({
      id,
      seen,
      status: "decided",
      decision: "Yes",
      decided_at: "x",
    });
    expect(ok.success && ok.data).toEqual({
      id,
      seen,
      status: "decided",
      decision: "Yes",
    });
    expect(
      decideSchema.safeParse({ id, seen, status: "cancelled", decision: "" })
        .success,
    ).toBe(true);
  });
  it("raises with a decider, a date and an optional brand", () => {
    const parsed = raiseDecisionSchema.safeParse({
      title: "Move to quarterly",
      context: "",
      options: "",
      recommendation: "",
      impact_if_delayed: "",
      decider_id: "a0000000-0000-4000-8000-000000000002",
      required_by: "2026-12-30",
      brand_id: "",
      status: "decided",
    });
    expect(parsed.success && parsed.data).toEqual({
      title: "Move to quarterly",
      context: null,
      options: null,
      recommendation: null,
      impact_if_delayed: null,
      decider_id: "a0000000-0000-4000-8000-000000000002",
      required_by: "2026-12-30",
      brand_id: null,
    });
  });
});

describe("remarkKey and registerErrorMessage", () => {
  it("puts a register row's remarks on its task, then project, then brand, then the page", () => {
    expect(
      remarkKey({
        anchorKind: "blocker",
        id: "b1",
        taskId: "t1",
        projectId: "p1",
        page: "tasks",
      }),
    ).toMatchObject({
      recordType: "task",
      recordId: "t1",
      anchor: "blocker:b1",
    });
    expect(
      remarkKey({
        anchorKind: "handoff",
        id: "h1",
        projectId: "p1",
        page: "tasks",
      }).recordType,
    ).toBe("project");
    expect(
      remarkKey({
        anchorKind: "decision",
        id: "x",
        brand: { id: "br", slug: "demo-foods" },
        page: "reviews",
      }),
    ).toMatchObject({
      recordType: "brand",
      recordId: "br",
      startPageKey: "brand:demo-foods",
    });
    expect(
      remarkKey({ anchorKind: "decision", id: "x", page: "reviews" }),
    ).toMatchObject({
      recordType: "page",
      recordId: null,
      pageKey: "reviews",
      anchor: "decision:x",
    });
  });
  it("never shows the database's own words for an unknown error (G-06)", () => {
    expect(
      registerErrorMessage(
        { code: "42501", message: "secret internals" },
        "blocker",
      ),
    ).toBe("You cannot make this change to this blocker.");
    expect(
      registerErrorMessage({ code: "XX000", message: "boom" }, "decision"),
    ).toBe("The decision could not be saved. Try again in a moment.");
  });
});

describe("the register Server Function files", () => {
  it('export only async functions and types ("use server" rule)', async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of [
      "blockers/actions.ts",
      "handoffs/actions.ts",
      "decisions/actions.ts",
    ]) {
      const text = readFileSync(`src/app/(app)/${file}`, "utf8");
      expect(text.startsWith('"use server";'), file).toBe(true);
      const exports = text.match(/^export\s+(\w+(\s+\w+)?)/gm) ?? [];
      for (const line of exports) {
        expect(line, `${file}: ${line}`).toMatch(
          /^export\s+(async function|interface|type)/,
        );
      }
    }
  });
});

describe("the blocker next-action rule matches alerts.rule_blocker_unowned (btrim, QA D6)", () => {
  it("counts spaces-only as missing and leaves other text alone", () => {
    const row = {
      status: "open" as const,
      owner: { id: "a", name: "Isha T." },
      next_action: "   ",
      review_on: "2026-12-30",
      required_by: null,
      created_at: "2026-12-20T05:00:00Z",
      resolved_at: null,
    };
    expect(blockerState(row, "2026-12-23").missing).toEqual(["next action"]);
    expect(
      blockerState({ ...row, next_action: "\n" }, "2026-12-23").missing,
    ).toEqual([]);
  });
});
