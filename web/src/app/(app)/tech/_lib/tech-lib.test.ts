import { describe, expect, it } from "vitest";
import {
  defectFields,
  evaluationFields,
  type FieldContext,
  incidentFields,
  releaseFields,
} from "../_components/record-fields";
import { ENUM_VALUES } from "@/lib/enums";
import type { Defect, Incident } from "./data";
import { techErrorMessage } from "./errors";
import {
  asDefectStatus,
  defectSteps,
  isOverdue,
  milestoneSteps,
  NO_RIGHTS,
  offersNewProject,
  otherProjectSteps,
  projectStepLabel,
  projectSteps,
  restoreText,
  targetText,
} from "./model";
import {
  decisionSchema,
  defectSchema,
  incidentSchema,
  newEvaluationSchema,
  newIncidentSchema,
  projectSchema,
  releaseSchema,
} from "./schema";
import { readSteps, stepsOffer, suggestedDays } from "./steps";

const ID = "d0000000-0000-4000-8000-000000000001";
const PROJECT = {
  id: ID,
  code: "PRJ-0001",
  name: "Store",
  unit: { code: "tech" },
};
const WORKER = { ...NO_RIGHTS, can_work: true };
const LEAD = {
  can_edit: true,
  can_work: true,
  can_lead: true,
  can_accept: true,
  can_decide: false,
};

describe("steps", () => {
  it("offers sending a proposal only once it is approved", () => {
    expect(projectSteps("awaiting_approval", false)).toEqual([
      "proposal_drafting",
      "cancelled",
    ]);
    expect(projectSteps("awaiting_approval", true)).toContain("proposal_sent");
  });

  it("leads a proposal without an approval back to drafting from a hold", () => {
    expect(projectSteps("on_hold", false, true)).toEqual([
      "proposal_drafting",
      "cancelled",
    ]);
    expect(projectSteps("cancelled", false, true)).toEqual([
      "proposal_drafting",
    ]);
    expect(projectSteps("on_hold", false)).toContain("live");
  });

  it("offers accepting a milestone to nobody who handed it in or owned the project", () => {
    const accepts = { ...WORKER, can_accept: true };
    expect(milestoneSteps("submitted", accepts, true)).toEqual(["in_progress"]);
  });

  it("leaves asking for approval to its own form, which names the approver", () => {
    expect(projectSteps("proposal_drafting", false)).not.toContain(
      "awaiting_approval",
    );
  });

  it("offers a milestone's steps by what the person may do", () => {
    expect(milestoneSteps("submitted", NO_RIGHTS)).toEqual([]);
    expect(milestoneSteps("submitted", WORKER)).toEqual(["in_progress"]);
    expect(
      milestoneSteps("submitted", { ...WORKER, can_accept: true }),
    ).toEqual(["accepted", "changes_requested", "in_progress"]);
    expect(milestoneSteps("cancelled", WORKER)).toEqual([]);
  });

  it("lets a developer fix a defect and the lead side close it", () => {
    expect(defectSteps("open", WORKER).map((s) => s.to)).toEqual(["fixed"]);
    expect(defectSteps("fixed", WORKER).map((s) => s.to)).toEqual(["open"]);
    expect(defectSteps("fixed", LEAD).map((s) => s.to)).toEqual([
      "closed",
      "open",
    ]);
    expect(defectSteps("closed", WORKER)).toEqual([]);
    expect(defectSteps("open", NO_RIGHTS)).toEqual([]);
  });

  it("offers New project to the roles docs/04 lets write one", () => {
    expect(offersNewProject("team_lead", "tech")).toBe(true);
    expect(offersNewProject("team_lead", "social_media")).toBe(false);
    expect(offersNewProject("founder", null)).toBe(true);
    expect(offersNewProject("business_head", null)).toBe(true);
    expect(offersNewProject("employee", "tech")).toBe(false);
  });

  it("moves a project outside AI and Tech from planned to under way to done, never into a proposal", () => {
    expect(otherProjectSteps("planning")).toEqual([
      "active",
      "on_hold",
      "cancelled",
    ]);
    expect(otherProjectSteps("active")).toContain("done");
    for (const status of ENUM_VALUES.project_status) {
      const next = otherProjectSteps(status);
      expect(next.length, status).toBeGreaterThan(0);
      expect(next, status).not.toContain(status);
      for (const step of ["proposal_drafting", "awaiting_approval", "uat"])
        expect(next, status).not.toContain(step);
    }
    expect(projectStepLabel("active", "on_hold")).toBe("Move to on hold");
    expect(projectStepLabel("active", "cancelled")).toBe("Cancel the project");
  });
});

describe("the steps a project starts with (Q-33)", () => {
  it("spreads them over the days from start to end, the last on the end", () => {
    expect(suggestedDays("2027-02-01", "2027-02-10", 5)).toEqual([
      "2027-02-02",
      "2027-02-04",
      "2027-02-06",
      "2027-02-08",
      "2027-02-10",
    ]);
    expect(suggestedDays("2027-02-01", "2027-02-02", 3)).toEqual([
      "2027-02-01",
      "2027-02-02",
      "2027-02-02",
    ]);
  });
  it("proposes no day it cannot know", () => {
    expect(suggestedDays("", "2027-02-10", 5)).toEqual([]);
    expect(suggestedDays("2027-02-01", "", 5)).toEqual([]);
    expect(suggestedDays("2027-02-10", "2027-02-01", 5)).toEqual([]);
  });
  it("reads only names from the setting", () => {
    expect(readSteps(["Research", " ", 3, "Strategy"])).toEqual([
      "Research",
      "Strategy",
    ]);
    expect(readSteps(undefined)).toEqual([]);
    expect(stepsOffer(5)).toBe("Start with the five steps");
    expect(stepsOffer(1)).toBe("Start with the one step");
  });
});

describe("words", () => {
  it("calls a defect overdue from the day after its due day, while open", () => {
    const row = { status: "open", due_on: "2026-12-24" };
    expect(isOverdue(row, "2026-12-24")).toBe(false);
    expect(isOverdue(row, "2026-12-25")).toBe(true);
    expect(isOverdue({ ...row, status: "fixed" }, "2026-12-25")).toBe(false);
    expect(isOverdue({ ...row, due_on: null }, "2026-12-25")).toBe(false);
  });

  it("gives the clock time to restore, and says when it is not restored", () => {
    const from = "2026-12-24T10:00:00Z";
    expect(restoreText(from, "2026-12-24T12:15:00Z")).toBe("2 h 15 min");
    expect(restoreText(from, "2026-12-26T10:00:00Z")).toBe("2 d");
    expect(restoreText(from, from)).toBe("Under a minute");
    expect(restoreText(from, null)).toBe("Not restored yet");
  });

  it("says where a result is against its target, and never makes one up", () => {
    expect(targetText(0.91, null)).toBe("No target set");
    expect(targetText(0.91, 0.9)).toBe("Above the target");
    expect(targetText(0.5, 0.9)).toBe("Below the target");
    expect(targetText(0.9, 0.9)).toBe("At the target");
  });

  it("reads an unknown status as open", () => {
    expect(asDefectStatus(null)).toBe("open");
    expect(asDefectStatus("closed")).toBe("closed");
  });
});

describe("what the forms send", () => {
  it("leaves out a field the form did not show, and empties one that was cleared", () => {
    expect(
      defectSchema.parse({ id: ID, seen: "{}", title: " Cart total " }),
    ).toEqual({
      id: ID,
      seen: {},
      title: "Cart total",
    });
    expect(
      defectSchema.parse({ id: ID, seen: "{}", title: "Cart", owner_id: "" }),
    ).toMatchObject({ owner_id: null });
    expect(
      Object.keys(
        incidentSchema.parse({ id: ID, seen: "{}", restored_at: "" }),
      ),
    ).toEqual(["id", "seen", "restored_at"]);
  });

  it("sends rolled back only when the form had it", () => {
    const base = {
      id: ID,
      seen: "{}",
      version: "1.0",
      released_at: "2026-12-24T18:00",
      notes: "",
    };
    expect(releaseSchema.parse(base)).not.toHaveProperty("rolled_back");
    expect(releaseSchema.parse({ ...base, leads: "yes" })).toMatchObject({
      rolled_back: false,
    });
    expect(
      releaseSchema.parse({ ...base, leads: "yes", rolled_back: "on" }),
    ).toMatchObject({ rolled_back: true });
  });

  it("reads times as India time", () => {
    expect(
      newIncidentSchema.parse({
        project_id: ID,
        severity: "high",
        started_at: "2026-12-24T10:00",
        restored_at: "",
      }),
    ).toMatchObject({
      started_at: "2026-12-24T04:30:00.000Z",
      restored_at: null,
    });
  });

  it("refuses a restore before the start", () => {
    const parsed = newIncidentSchema.safeParse({
      project_id: ID,
      severity: "high",
      started_at: "2026-12-24T10:00",
      restored_at: "2026-12-24T09:00",
    });
    expect(parsed.error?.issues[0].path).toEqual(["restored_at"]);
  });

  it("asks for a reason to return a proposal, and for amber or red", () => {
    expect(
      decisionSchema.safeParse({
        id: ID,
        seen: "{}",
        decision: "return",
        note: " ",
      }).success,
    ).toBe(false);
    expect(
      decisionSchema.safeParse({
        id: ID,
        seen: "{}",
        decision: "approve",
        note: "",
      }).success,
    ).toBe(true);
    // The window in the list approves only: it sends no note at all.
    expect(
      decisionSchema.safeParse({ id: ID, seen: "{}", decision: "approve" })
        .data,
    ).toMatchObject({ decision: "approve", note: null });
    expect(
      decisionSchema.safeParse({ id: ID, seen: "{}", decision: "return" })
        .success,
    ).toBe(false);
    const project = {
      id: ID,
      seen: "{}",
      name: "Store",
      owner_id: ID,
      start_on: "",
      target_end_on: "",
      description: "",
      health_reason: "",
    };
    expect(
      projectSchema.safeParse({ ...project, health: "amber" }).success,
    ).toBe(false);
    expect(
      projectSchema.safeParse({ ...project, health: "green" }).success,
    ).toBe(true);
  });

  it("is not saved without the version the fields were filled from", () => {
    for (const seen of [undefined, "", "v1", "[]", "null"])
      expect(
        defectSchema.safeParse({ id: ID, seen, title: "Cart" }).success,
      ).toBe(false);
  });

  it("takes plain numbers only for a result", () => {
    const run = {
      project_id: ID,
      metric: "accuracy",
      run_at: "2026-12-24T10:00",
      release_id: "",
    };
    expect(newEvaluationSchema.parse({ ...run, value: "0.91" }).value).toBe(
      0.91,
    );
    for (const value of ["", "91%", "NaN", "1e9"])
      expect(newEvaluationSchema.safeParse({ ...run, value }).success).toBe(
        false,
      );
  });
});

describe("which fields a person is offered", () => {
  const context: FieldContext = {
    lead: false,
    fixers: [],
    releases: [],
    hours: [{ severity: "critical", hours: 9 }],
    today: "2026-12-24",
    now: "2026-12-24T18:00",
  };
  const lead = { ...context, lead: true };
  const names = (fields: { name: string }[]) => fields.map((f) => f.name);
  const defect: Defect = {
    id: ID,
    title: "Cart total",
    severity: "high",
    status: "open",
    reported_on: "2026-12-20",
    due_on: "2026-12-22",
    resolved_on: null,
    owner_id: null,
    owner: null,
    project: PROJECT,
  };
  const incident: Incident = {
    id: ID,
    severity: "high",
    started_at: "2026-12-24T04:30:00Z",
    restored_at: null,
    cause: null,
    release_id: null,
    release: null,
    project: PROJECT,
  };

  it("keeps the Team Lead's columns from everyone else", () => {
    expect(names(defectFields(context, defect))).toEqual(["title"]);
    expect(names(releaseFields(context))).not.toContain("rolled_back");
    expect(names(incidentFields(context))).not.toContain("cause");
    expect(names(evaluationFields(context))).not.toContain("target");
    expect(evaluationFields(context, {} as never)).toEqual([]);
  });

  it("settles the severity once a defect is fixed, and lets the lead correct the day", () => {
    expect(names(defectFields(lead, defect))).toContain("severity");
    const fixed = { ...defect, status: "fixed", resolved_on: "2026-12-21" };
    expect(names(defectFields(lead, fixed as Defect))).toEqual([
      "title",
      "owner_id",
      "resolved_on",
    ]);
  });

  it("gives a worker an incident's times until it is restored", () => {
    expect(names(incidentFields(context, incident))).toEqual([
      "started_at",
      "restored_at",
    ]);
    expect(
      incidentFields(context, {
        ...incident,
        restored_at: "2026-12-24T05:30:00Z",
      }),
    ).toEqual([]);
  });

  it("shows the fix times of the database", () => {
    const severity = defectFields(context).find((f) => f.name === "severity");
    expect(severity?.hint).toContain("critical 9");
  });
});

describe("refused writes in plain words", () => {
  it.each([
    [
      "defects.title: looks like a password, key, login or account number; leave it out (G-06, G-07)",
      /password, key, login/,
    ],
    [
      "projects.status: the proposal needs its internal approval before it is sent",
      /internal approval/,
    ],
    [
      "projects.approver_id: choose the Business Head, a head or a Team Lead who can open the project and does not own it",
      /Choose an approver who can open this project/,
    ],
    [
      "proposal: it changed after this page was opened; read it again, then decide",
      /Nothing was decided/,
    ],
    [
      "projects.status: its proposal was never approved, so it goes back to proposal drafting",
      /has no approval/,
    ],
    [
      "defects: the Team Lead changes the severity, the fixer and the day it was reported",
      /Only the Team Lead/,
    ],
    [
      'violates check constraint "incidents_restored_after_started"',
      /restored after it started/,
    ],
  ])("%s", (message, words) => {
    expect(techErrorMessage({ code: "22023", message })).toMatch(words);
  });

  it("shows no database detail it does not know", () => {
    const text = techErrorMessage({
      code: "XX000",
      message: "relation private.secret_table does not exist",
    });
    expect(text).not.toContain("secret_table");
    expect(techErrorMessage({ code: "42501", message: "new row" })).toMatch(
      /You cannot make this change/,
    );
  });
});
