import { describe, expect, it } from "vitest";
import {
  brandText,
  projectValueAccess,
  projectValueColumn,
  recurringAccess,
  tasksAccess,
} from "./access";
import { taskErrorMessage } from "./errors";
import { availableMoves, type MoveContext, movesFor } from "./moves";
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
    expect(targets({ role: "hr", status: "submitted" })).toEqual([]);
  });

  it("gives who only checks the work the decision, and neither handing out nor cancelling (Q-48)", () => {
    const checks = { role: "hr", checks: true } as const;
    expect(targets({ ...checks, status: "submitted" })).toEqual([
      "under_review:none",
      "approved:approve",
      "changes_requested:note",
    ]);
    expect(targets({ ...checks, status: "approved" })).toEqual(["closed:none"]);
    for (const status of ["draft", "in_progress", "cancelled"] as const)
      expect(targets({ ...checks, status }), status).toEqual([]);
  });

  it("lets the Business Head and the Founder decide on a task of their own, nobody else (P2-T11)", () => {
    for (const role of ["business_head", "founder"] as const) {
      expect(targets({ role, isAssignee: true, status: "submitted" })).toEqual(
        targets({ role, status: "submitted" }),
      );
      // Each step is offered once.
      const own = targets({ role, isAssignee: true, status: "approved" });
      expect(new Set(own).size).toBe(own.length);
    }
    expect(
      targets({
        role: "digital_marketing_head",
        isAssignee: true,
        status: "submitted",
      }),
    ).toEqual([]);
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

describe("round 2 (P1-T14): access, brand, evidence link, reasons, N", () => {
  const id = {
    task_id: "d0000000-0000-4000-8000-000000000001",
    key: "KG-1001",
  };

  it("lets the docs/04 §3 writers file tasks, everyone else work on their own (D9 (a))", () => {
    const own = [
      "sales_exec",
      "sales_ops",
      "hr",
      "talent",
      "finance",
      "portal_admin",
    ] as const;
    expect(own.map((r) => tasksAccess(r))).toEqual(own.map(() => "own"));
    const work = [
      "founder",
      "business_head",
      "digital_marketing_head",
      "operations_head",
      "sales_head",
      "account_manager",
      "team_lead",
      "employee",
    ] as const;
    expect(work.map((r) => tasksAccess(r))).toEqual(work.map(() => "work"));
    // The Head of Sales gives single tasks; the lists stay with who had them (Q-50).
    expect(work.filter((r) => !recurringAccess(r))).toEqual(["sales_head"]);
    expect(own.filter((r) => recurringAccess(r))).toEqual([]);
  });

  it("offers the Head of Sales what is theirs on each task (Q-50)", () => {
    const me = { person: { id: "hos" }, role: "sales_head" as const };
    const offered = (
      status: Parameters<typeof movesFor>[1]["status"],
      more: Partial<Parameters<typeof movesFor>[1]>,
    ) =>
      movesFor(me, {
        status,
        assignee_id: "jai",
        assigned_by: "bh",
        reviewer_id: null,
        ...more,
      }).map((move) => move.to);
    // Given to another team: no decision on it.
    expect(offered("in_progress", { heads: true })).toEqual(["cancelled"]);
    expect(offered("submitted", { heads: true })).toEqual(["cancelled"]);
    expect(offered("cancelled", { heads: true })).toEqual(["assigned"]);
    // One of their people's: as a Team Lead.
    expect(offered("submitted", { heads: true, checks: true })).toEqual([
      "under_review",
      "approved",
      "changes_requested",
      "cancelled",
    ]);
    // One that only their check is for, and one they merely see.
    expect(offered("submitted", { checks: true })).toEqual([
      "under_review",
      "approved",
      "changes_requested",
    ]);
    expect(offered("submitted", {})).toEqual([]);
    // Their own: the steps of the work.
    expect(offered("in_progress", { assignee_id: "hos" })).toEqual([
      "submitted",
      "blocked",
    ]);
  });

  it("shows projects.value to the Founder, BH, Finance, Head of Sales, and the AM on its brands (docs/04 §6)", () => {
    for (const role of [
      "founder",
      "business_head",
      "finance",
      "sales_head",
    ] as const) {
      expect(projectValueAccess(role)).toBe(true);
    }
    for (const role of [
      "team_lead",
      "digital_marketing_head",
      "operations_head",
      "employee",
      "account_manager",
    ] as const) {
      expect(projectValueAccess(role)).toBe(false);
    }
    expect(projectValueColumn("account_manager")).toBe(true);
    expect(projectValueColumn("team_lead")).toBe(false);
  });

  it("names a hidden brand Brand hidden, never Internal (G-10)", () => {
    expect(brandText(null, null)).toBe("Internal");
    expect(brandText("b1", null)).toBe("Brand hidden");
    expect(brandText("b1", "Demo Foods")).toBe("Demo Foods");
  });

  it("accepts only http(s) evidence links (security L-4)", () => {
    const parse = (url: string) =>
      moveSchema.safeParse({ ...id, to: "submitted", deliverable_url: url })
        .success;
    expect(parse("https://drive.example/a")).toBe(true);
    expect(parse("http://drive.example/a")).toBe(true);
    expect(parse("javascript:alert(1)")).toBe(false);
    expect(parse("ftp://drive.example/a")).toBe(false);
    expect(parse("data:text/html,x")).toBe(false);
  });

  it("treats tabs and newlines as no reason (QA D4)", () => {
    expect(
      moveSchema.safeParse({ ...id, to: "cancelled", note: "\n\t " }).success,
    ).toBe(false);
    expect(
      moveSchema.parse({ ...id, to: "cancelled", note: "\t Paused \n" }).note,
    ).toBe("Paused");
  });

  it("words the refusals to the Head of Sales plainly (Q-50)", () => {
    const said = (message: string) =>
      taskErrorMessage({ code: "42501", message: `tasks: ${message}` });
    expect(
      said(
        "choose the department of the person who gets the task (docs/04 §3)",
      ),
    ).toBe("Choose the department of the person who gets the task.");
    expect(
      said(
        "a task that somebody else gave to the sales people stays in Sales and Sales Operations; the Head of Sales gives a new one to another team (docs/04 §3)",
      ),
    ).toMatch(/Give a new task to another team\.$/);
    expect(
      said(
        "the Head of Sales gave this task and cancels it; whoever does it moves it on, and whoever checks that person decides on it (docs/04 §3)",
      ),
    ).toMatch(/^You gave this task/);
    expect(
      said(
        "this work was handed in, so its person and its due time stay for good; give a new task instead (docs/02 F8)",
      ),
    ).toBe(
      "The work was handed in, so its person and its due time stay. Give a new task instead.",
    );
    expect(
      said("this due time is over already; choose a later one (docs/02 F8)"),
    ).toBe("This due time is over already. Choose a later one.");
    expect(
      said(
        "this person has no department; choose one of Kiganto Agency (docs/04 §3)",
      ),
    ).toBe(
      "This person has no department of their own. Choose one of Kiganto Agency.",
    );
    expect(
      said(
        "the evidence and the progress of a task belong to whoever does it (docs/04 §3)",
      ),
    ).toMatch(/^Only the person who does this task/);
  });

  it("words the round 2 refusals plainly", () => {
    expect(
      taskErrorMessage({
        code: "42501",
        message:
          "tasks: a task is approved or sent back for changes only after it is submitted (docs/02 F8)",
      }),
    ).toBe(
      "A task is approved or sent back for changes only after it is submitted.",
    );
    expect(
      taskErrorMessage({
        code: "42501",
        message:
          "tasks: this role does not file tasks; the Founder, Business Head, DMH, Operations Head, Head of Sales, Account Managers, Team Leads and employees do (docs/04 §3)",
      }),
    ).toBe("Your role does not file tasks. Ask your lead to add it.");
    expect(
      taskErrorMessage({
        code: "42501",
        message:
          "tasks: this role changes only the tasks assigned to it (docs/04 §3)",
      }),
    ).toBe("You can change only the tasks assigned to you.");
    expect(
      taskErrorMessage({
        code: "42501",
        message:
          "tasks: the person who submitted the task does not approve it (docs/02 F8)",
      }),
    ).toBe("You submitted this task, so someone else approves it.");
    expect(
      taskErrorMessage({
        code: "23514",
        message:
          'new row for relation "tasks" violates check constraint "tasks_deliverable_url_http"',
      }),
    ).toBe("Add a full link, starting with https://");
  });
});
