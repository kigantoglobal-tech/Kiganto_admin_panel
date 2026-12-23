import { describe, expect, it } from "vitest";
import { isNewTaskShortcut } from "../_components/NewTaskShortcut";
import {
  brandText,
  projectValueAccess,
  projectValueColumn,
  tasksAccess,
} from "./access";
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

describe("round 2 (P1-T14): access, brand, evidence link, reasons, N", () => {
  const id = {
    task_id: "d0000000-0000-4000-8000-000000000001",
    key: "KG-1001",
  };

  it("lets the docs/04 §3 writers file tasks, everyone else work on their own, the Founder read (D9 (a))", () => {
    const own = [
      "sales_head",
      "sales_exec",
      "sales_ops",
      "hr",
      "talent",
      "finance",
      "portal_admin",
    ] as const;
    expect(own.map((r) => tasksAccess(r))).toEqual(own.map(() => "own"));
    const work = [
      "business_head",
      "digital_marketing_head",
      "operations_head",
      "account_manager",
      "team_lead",
      "employee",
    ] as const;
    expect(work.map((r) => tasksAccess(r))).toEqual(work.map(() => "work"));
    expect(tasksAccess("founder")).toBe("read");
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

  it("words the round 2c Founder refusals plainly (D13)", () => {
    expect(
      taskErrorMessage({
        code: "22023",
        message:
          "tasks: the Founder reads tasks only, so no task is assigned to the Founder (docs/04 §3)",
      }),
    ).toBe(
      "The Founder reads tasks only, so a task cannot be assigned to the Founder.",
    );
    expect(
      taskErrorMessage({
        code: "22023",
        message:
          "tasks: the Founder reads tasks only, so no task is reviewed by the Founder (docs/04 §3)",
      }),
    ).toBe(
      "The Founder reads tasks only, so the Founder cannot be a task's reviewer.",
    );
    expect(
      taskErrorMessage({
        code: "42501",
        message: "tasks: the Founder reads tasks only (docs/04 §3)",
      }),
    ).toBe("The Founder reads tasks only.");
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
          "tasks: this role does not file tasks; the Business Head, DMH, Operations Head, Account Managers, Team Leads and employees do (docs/04 §3)",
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

  it("opens a new task on a plain N, never while typing (QA D7)", () => {
    const key = (init: KeyboardEventInit, target?: Element) => {
      const event = new KeyboardEvent("keydown", init);
      if (target) Object.defineProperty(event, "target", { value: target });
      return isNewTaskShortcut(event);
    };
    expect(key({ key: "n" })).toBe(true);
    expect(key({ key: "N", shiftKey: true })).toBe(true);
    expect(key({ key: "n", ctrlKey: true })).toBe(false);
    expect(key({ key: "n", metaKey: true })).toBe(false);
    expect(key({ key: "m" })).toBe(false);
    expect(key({ key: "n" }, document.createElement("input"))).toBe(false);
    expect(key({ key: "n" }, document.createElement("textarea"))).toBe(false);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const inside = document.createElement("button");
    dialog.append(inside);
    expect(key({ key: "n" }, inside)).toBe(false);
  });
});
