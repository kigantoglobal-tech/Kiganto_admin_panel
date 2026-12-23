import { describe, expect, it } from "vitest";
import { taskErrorMessage } from "./errors";
import { availableMoves, type MoveContext } from "./moves";
import {
  istLocalToIso,
  isoToIstLocal,
  moveSchema,
  newTaskSchema,
} from "./schema";

const base: MoveContext = {
  status: "assigned",
  isAssignee: false,
  isAssigner: false,
  isReviewer: false,
  role: "employee",
};

const targets = (ctx: Partial<MoveContext>) =>
  availableMoves({ ...base, ...ctx }).map((move) => `${move.to}:${move.need}`);

describe("availableMoves (docs/02 F8)", () => {
  it("walks the assignee through the work steps only", () => {
    expect(targets({ isAssignee: true, status: "assigned" })).toEqual([
      "acknowledged:none",
      "in_progress:none",
    ]);
    expect(targets({ isAssignee: true, status: "in_progress" })).toEqual([
      "submitted:submit",
      "blocked:blocked",
    ]);
    expect(targets({ isAssignee: true, status: "changes_requested" })).toEqual([
      "in_progress:none",
    ]);
    expect(targets({ isAssignee: true, status: "submitted" })).toEqual([]);
    expect(targets({ isAssignee: true, status: "approved" })).toEqual([
      "closed:none",
    ]);
  });

  it("never offers the assignee approval or cancelling, whatever its role", () => {
    for (const status of [
      "submitted",
      "under_review",
      "in_progress",
    ] as const) {
      const moves = targets({ isAssignee: true, status, role: "team_lead" });
      expect(
        moves.some(
          (move) => move.startsWith("approved") || move.startsWith("cancelled"),
        ),
      ).toBe(false);
    }
  });

  it("gives the reviewer the decision, with a note for changes and a reason for cancelling", () => {
    expect(targets({ isReviewer: true, status: "submitted" })).toEqual([
      "under_review:none",
      "approved:approve",
      "changes_requested:note",
      "cancelled:reason",
    ]);
    expect(targets({ role: "team_lead", status: "cancelled" })).toEqual([
      "assigned:none",
    ]);
  });

  it("offers nothing to a reader who neither works on nor approves the task", () => {
    expect(targets({ role: "employee", status: "submitted" })).toEqual([]);
    expect(targets({ role: "founder", status: "submitted" })).toEqual([]);
  });

  it("lets the person who filed a draft for themselves start it", () => {
    expect(
      targets({ isAssignee: true, isAssigner: true, status: "draft" }),
    ).toEqual(["assigned:none"]);
    expect(targets({ isAssignee: true, status: "draft" })).toEqual([]);
  });
});

describe("taskErrorMessage", () => {
  it("turns the database's own messages into plain words", () => {
    expect(
      taskErrorMessage({
        code: "23514",
        message:
          "tasks: add a reason for blocking and the person who can unblock it (docs/02 F8)",
      }),
    ).toBe("Add a reason for blocking and the person who can unblock it.");
    expect(
      taskErrorMessage({
        code: "23514",
        message: "tasks: add a note saying what to change (docs/02 F8)",
      }),
    ).toBe("Add a note saying what to change.");
    expect(
      taskErrorMessage({
        code: "42501",
        message:
          "tasks: the assignee, or whoever holds their approvals delegation, does not move the due date (docs/04 §4)",
      }),
    ).toBe("Only the people who approve this task can change its due date.");
  });

  it("never shows other database text", () => {
    expect(
      taskErrorMessage({
        code: "42501",
        message: 'new row violates row-level security policy for table "tasks"',
      }),
    ).toBe("You cannot make this change to this task.");
    expect(
      taskErrorMessage({ code: "XX000", message: "internal detail" }),
    ).toBe("The task could not be saved. Try again in a moment.");
  });
});

describe("IST times (G-09)", () => {
  it("reads a datetime-local value as India time", () => {
    expect(istLocalToIso("2027-03-05T18:30")).toBe("2027-03-05T13:00:00.000Z");
    expect(istLocalToIso("2027-03-01T00:15")).toBe("2027-02-28T18:45:00.000Z");
  });

  it("refuses times that do not exist", () => {
    expect(istLocalToIso("2027-02-30T10:00")).toBeNull();
    expect(istLocalToIso("2027-03-05T24:00")).toBeNull();
    expect(istLocalToIso("05-03-2027 18:30")).toBeNull();
  });

  it("writes a UTC instant back as the IST wall clock", () => {
    expect(isoToIstLocal(new Date("2027-03-05T13:00:00Z"))).toBe(
      "2027-03-05T18:30",
    );
  });
});

describe("form schemas (docs/09 §6, the same schema as the Server Action)", () => {
  const ok = {
    title: "Write the February captions",
    department_id: "c0000000-0000-4000-8000-000000000001",
    assignee_id: "a0000000-0000-4000-8000-000000000010",
    priority: "normal",
    effort: "s",
    due: "2027-03-05T18:30",
  };

  it("accepts a complete task and turns empty choices into null", () => {
    const parsed = newTaskSchema.parse({
      ...ok,
      reviewer_id: "",
      brand_id: "",
      description: "  ",
    });
    expect(parsed.reviewer_id).toBeNull();
    expect(parsed.brand_id).toBeNull();
    expect(parsed.description).toBeNull();
  });

  it("names the missing field in plain words", () => {
    const result = newTaskSchema.safeParse({ ...ok, title: " ", due: "" });
    expect(result.success).toBe(false);
    const messages = result.success
      ? []
      : result.error.issues.map((issue) => issue.message);
    expect(messages).toContain("Add a title: the action to take.");
    expect(messages).toContain("Add a due date and time.");
  });

  it("requires the reasons docs/02 F8 names", () => {
    const id = {
      task_id: "d0000000-0000-4000-8000-000000000001",
      key: "KG-1001",
    };
    const blocked = moveSchema.safeParse({ ...id, to: "blocked", note: "" });
    expect(
      blocked.success ? [] : blocked.error.issues.map((issue) => issue.message),
    ).toEqual([
      "Add a reason for blocking.",
      "Choose the person who can unblock it.",
    ]);
    expect(moveSchema.safeParse({ ...id, to: "cancelled" }).success).toBe(
      false,
    );
    expect(
      moveSchema.safeParse({ ...id, to: "changes_requested", note: " " })
        .success,
    ).toBe(false);
    expect(moveSchema.parse({ ...id, to: "approved", score: "4" }).score).toBe(
      4,
    );
    expect(
      moveSchema.safeParse({ ...id, to: "approved", score: "6" }).success,
    ).toBe(false);
  });
});
