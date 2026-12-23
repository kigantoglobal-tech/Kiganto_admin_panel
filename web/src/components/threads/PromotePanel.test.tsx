import { describe, expect, it } from "vitest";
import { systemLinkOf } from "./model";
import {
  defaultTitle,
  promoteErrorMessage,
  promoteKinds,
  recordHref,
} from "./PromotePanel";

describe("promoteKinds (UI only; the database decides)", () => {
  it("offers a task on any remark, a decision only on a decision remark for TL and above", () => {
    expect(promoteKinds("employee", "question")).toEqual(["task"]);
    expect(promoteKinds("employee", "decision")).toEqual(["task"]);
    expect(promoteKinds("team_lead", "decision")).toEqual(["task", "decision"]);
    expect(promoteKinds("account_manager", "note")).toEqual(["task"]);
    expect(promoteKinds("portal_admin", "decision")).toEqual([]);
  });
  it("offers no task to the roles the database always refuses (QA D3)", () => {
    for (const role of ["founder", "hr", "talent", "finance"] as const) {
      expect(promoteKinds(role, "note"), role).toEqual([]);
    }
    expect(promoteKinds("founder", "decision")).toEqual(["decision"]);
    expect(promoteKinds("business_head", "note")).toEqual(["task"]);
  });
});

describe("defaultTitle and recordHref", () => {
  it("takes the first line, at most 120 characters", () => {
    expect(defaultTitle("  Get the logo files \nThey are needed")).toBe(
      "Get the logo files",
    );
    expect(defaultTitle("x".repeat(300))).toHaveLength(120);
  });
  it("opens the task by key and the decision by id", () => {
    expect(
      recordHref({ kind: "task", id: "i", key: "KG-1041", created: true }),
    ).toBe("/tasks/KG-1041");
    expect(
      recordHref({
        kind: "decision",
        id: "abc",
        key: "Decision",
        created: false,
      }),
    ).toBe("/decisions/abc");
  });
});

describe("promoteErrorMessage", () => {
  it("explains the leak refusal in plain words", () => {
    expect(
      promoteErrorMessage(
        {
          code: "42501",
          message:
            "promote: people who cannot read this remark would see the new record; file it by hand",
        },
        "task",
      ),
    ).toMatch(/^Some people who would see this task cannot read this remark/);
  });
  it("hides unknown database text", () => {
    expect(
      promoteErrorMessage(
        { code: "XX000", message: "internal detail" },
        "decision",
      ),
    ).toBe("It could not be saved. Try again in a moment.");
    expect(
      promoteErrorMessage(
        {
          code: "42501",
          message: "promote: this message is not one you can read",
        },
        "task",
      ),
    ).toBe(
      "You cannot make a task from this message. Ask your team lead to make it.",
    );
  });
});

describe("systemLinkOf (the promoted_* line's link)", () => {
  it("takes an in-app task or decision link only", () => {
    expect(systemLinkOf([{ name: "KG-1041", url: "/tasks/KG-1041" }])).toEqual({
      name: "KG-1041",
      url: "/tasks/KG-1041",
    });
    expect(
      systemLinkOf([
        {
          name: "Decision",
          url: "/decisions/16000000-0000-4000-8000-000000000001",
        },
      ])?.url,
    ).toBe("/decisions/16000000-0000-4000-8000-000000000001");
    expect(
      systemLinkOf([{ name: "x", url: "https://evil.test/tasks/KG-1" }]),
    ).toBeNull();
    expect(systemLinkOf([{ name: "x", url: "/tasks/../admin" }])).toBeNull();
    expect(systemLinkOf([{ name: "x", url: "//evil.test" }])).toBeNull();
    expect(systemLinkOf(null)).toBeNull();
    expect(systemLinkOf([{ name: 1, url: "/tasks/KG-1" }])).toBeNull();
  });
});

describe("defaultTitle with CRLF (QA D6)", () => {
  it("drops the carriage return and edge spaces", () => {
    expect(defaultTitle("Send the deck  \r\nby Friday")).toBe("Send the deck");
  });
});
