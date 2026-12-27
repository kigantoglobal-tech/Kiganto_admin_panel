import { describe, expect, it } from "vitest";
import { APP_ROLES } from "@/lib/enums";
import { flattenNav, navForRole } from "@/lib/nav";
import { importsAccess, readsEveryImport } from "./access";
import { ERROR_CODES } from "./contract";
import { errorText, waitText } from "./messages";

describe("errorText", () => {
  it.each(
    ERROR_CODES.flatMap((code) => [
      [code, "check"] as const,
      [code, "apply"] as const,
    ]),
  )("%s on %s: a title and what to do, in plain words", (code, step) => {
    const text = errorText(code, { step });
    expect(text.title.length).toBeGreaterThan(5);
    expect(text.detail.length).toBeGreaterThan(5);
    // Sentence case, no emoji (G-14).
    expect(text.title[0]).toBe(text.title[0].toUpperCase());
    expect(`${text.title} ${text.detail}`).not.toMatch(
      /\p{Extended_Pictographic}/u,
    );
  });

  it("says how long to wait after 429", () => {
    expect(
      errorText("rate_limited", { step: "check", retryAfterSeconds: 598 })
        .detail,
    ).toContain("Try again in 10 minutes.");
  });

  it("names the status after 409", () => {
    expect(
      errorText("import_not_ready", { step: "apply", status: "applied" })
        .detail,
    ).toContain("It is now applied.");
  });

  it("asks for a new check after 409 file_changed", () => {
    const text = errorText("file_changed", {
      step: "apply",
      status: undefined,
    });
    expect(text.title).toBe("This file is not the one you checked");
    expect(text.detail).toContain("Check it again before applying.");
  });

  it("never says nothing was written when an apply's outcome is unknown", () => {
    for (const code of [
      "outcome_unknown",
      "timeout",
      "unreachable",
      "internal",
    ] as const) {
      expect(errorText(code, { step: "apply" }).detail).not.toContain(
        "Nothing was written",
      );
    }
  });
});

describe("waitText", () => {
  it.each([
    [1, "1 second"],
    [45, "45 seconds"],
    [60, "1 minute"],
    [61, "2 minutes"],
    [598, "10 minutes"],
    [0, "1 second"],
  ])("%i s is %s", (seconds, text) => {
    expect(waitText(seconds)).toBe(text);
  });
});

describe("importsAccess (docs/04 §3)", () => {
  it("lets HR, Finance, the Portal Admin and (P1-T24) the Founder, the Business Head and the leads and heads load", () => {
    const byRole = Object.fromEntries(
      APP_ROLES.map((role) => [role, importsAccess(role)]),
    );
    expect(byRole).toEqual({
      founder: "upload",
      business_head: "upload",
      digital_marketing_head: "upload",
      operations_head: "upload",
      sales_head: "upload",
      sales_exec: "none",
      sales_ops: "none",
      account_manager: "upload",
      team_lead: "upload",
      employee: "none",
      hr: "upload",
      talent: "none",
      finance: "upload",
      portal_admin: "upload",
    });
  });

  it("shows every import to the Founder, the Business Head and the Portal Admin only (imports_select)", () => {
    expect(APP_ROLES.filter((role) => readsEveryImport(role))).toEqual([
      "founder",
      "business_head",
      "portal_admin",
    ]);
  });

  it("matches the sidebar: the Imports link shows for exactly these roles", () => {
    for (const role of APP_ROLES) {
      const linked = flattenNav(navForRole(role)).some(
        (link) => link.href === "/admin/imports",
      );
      expect(linked, role).toBe(importsAccess(role) !== "none");
    }
  });
});
