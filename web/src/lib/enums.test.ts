import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  APP_ROLES,
  ENUM_NAMES,
  ENUM_VALUES,
  ROLE_LABELS,
  STATUS_TONES,
  TONES,
  enumLabel,
  enumTone,
  roleWithDepartment,
  humanizeEnumValue,
  isEnumValue,
  roleLabel,
  type EnumName,
} from "./enums";

/** spec/schema.json, the source of every enum (CLAUDE.md: the spec is the truth). */
const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(
  readFileSync(join(here, "..", "..", "..", "spec", "schema.json"), "utf8"),
) as { enums: Record<string, { values: string[] }> };

describe("enum values", () => {
  it("match spec/schema.json exactly, enum by enum and in order", () => {
    expect([...ENUM_NAMES]).toEqual(Object.keys(schema.enums).sort());
    for (const name of ENUM_NAMES) {
      expect([...ENUM_VALUES[name]], name).toEqual(schema.enums[name]?.values);
    }
  });

  it("include the 14 roles", () => {
    expect(APP_ROLES).toHaveLength(14);
    expect(new Set(APP_ROLES).size).toBe(14);
  });

  it("recognises values of an enum and nothing else", () => {
    expect(isEnumValue("task_status", "blocked")).toBe(true);
    expect(isEnumValue("task_status", "Blocked")).toBe(false);
    expect(isEnumValue("task_status", "green")).toBe(false);
    expect(isEnumValue("task_status", null)).toBe(false);
    expect(isEnumValue("task_status", 3)).toBe(false);
  });
});

describe("labels", () => {
  it("are sentence case by default", () => {
    expect(humanizeEnumValue("changes_requested")).toBe("Changes requested");
    expect(humanizeEnumValue("in_progress")).toBe("In progress");
    expect(enumLabel("task_status", "under_review")).toBe("Under review");
  });

  it("keep the spelling of names and abbreviations", () => {
    expect(enumLabel("opp_stage", "c1")).toBe("C1");
    expect(enumLabel("opp_stage", "sow")).toBe("SOW");
    expect(enumLabel("project_kind", "ai_agent")).toBe("AI agent");
    expect(enumLabel("project_kind", "saas")).toBe("SaaS");
    expect(enumLabel("payment_method", "upi")).toBe("UPI");
    expect(enumLabel("social_platform", "whatsapp")).toBe("WhatsApp");
    expect(enumLabel("social_platform", "youtube")).toBe("YouTube");
    expect(enumLabel("provider", "ga4")).toBe("GA4");
    expect(enumLabel("provider", "kiganto_crm")).toBe("Kiganto CRM");
    expect(enumLabel("link_kind", "meta_ads_manager")).toBe("Meta Ads Manager");
    expect(enumLabel("lead_source", "meta_ads")).toBe("Meta ads");
    expect(enumLabel("effort", "xl")).toBe("XL");
    expect(enumLabel("run_status", "ok")).toBe("OK");
  });

  it("use the overrides where the word rule is wrong", () => {
    expect(enumLabel("thread_status", "done_check")).toBe("Done, to check");
    expect(enumLabel("seo_issue_status", "wont_fix")).toBe("Won't fix");
    expect(enumLabel("kpi_unit", "inr")).toBe("Rupees");
  });

  it("name every role as docs/04 §1 does", () => {
    expect(roleLabel("sales_head")).toBe("Head of Sales");
    expect(roleLabel("portal_admin")).toBe("Portal Admin");
    expect(enumLabel("app_role", "hr")).toBe("HR");
    expect(Object.keys(ROLE_LABELS).sort()).toEqual([...APP_ROLES].sort());
  });

  it("exist for every value of every enum, without underscores, starting with a capital", () => {
    for (const name of ENUM_NAMES) {
      for (const value of ENUM_VALUES[name]) {
        const label = enumLabel(name, value as never);
        expect(label, `${name}.${value}`).not.toMatch(/_/);
        expect(label, `${name}.${value}`).toMatch(/^[A-Z0-9]/);
        expect(label.trim(), `${name}.${value}`).toBe(label);
      }
    }
  });

  it("show an unknown value as it is rather than hiding it", () => {
    expect(enumLabel("task_status", "something_new" as never)).toBe(
      "Something new",
    );
  });
});

describe("status colours", () => {
  /** Enums that hold a status, a stage or a level (docs/09 §1 status colours). */
  const STATUS_LIKE = ENUM_NAMES.filter(
    (name) =>
      /_(status|stage|state)$/.test(name) ||
      [
        "health",
        "severity",
        "priority",
        "notif_priority",
        "qualification",
        "review_decision",
        "rsvp",
      ].includes(name),
  );

  it("cover every status-like enum, value by value", () => {
    for (const name of STATUS_LIKE) {
      const tones = STATUS_TONES[name] as Record<string, string> | undefined;
      expect(tones, name).toBeDefined();
      expect(Object.keys(tones ?? {}).sort(), name).toEqual(
        [...ENUM_VALUES[name]].sort(),
      );
    }
  });

  it("use only the five tones", () => {
    for (const name of Object.keys(STATUS_TONES) as EnumName[]) {
      for (const tone of Object.values(STATUS_TONES[name] ?? {})) {
        expect(TONES).toContain(tone);
      }
    }
  });

  it("follow docs/09 §1: green on track, amber attention, red breach, grey closed off", () => {
    expect(enumTone("health", "green")).toBe("ok");
    expect(enumTone("health", "amber")).toBe("attention");
    expect(enumTone("health", "red")).toBe("critical");
    expect(enumTone("task_status", "blocked")).toBe("critical");
    expect(enumTone("task_status", "changes_requested")).toBe("attention");
    expect(enumTone("task_status", "approved")).toBe("ok");
    expect(enumTone("task_status", "cancelled")).toBe("neutral");
    expect(enumTone("alert_state", "open")).toBe("critical");
  });

  it("leave categories neutral: colour is for status only", () => {
    expect(enumTone("social_platform", "instagram")).toBe("neutral");
    expect(enumTone("app_role", "founder")).toBe("neutral");
    expect(enumTone("task_status", "unknown" as never)).toBe("neutral");
  });
});

describe("roleWithDepartment", () => {
  it("names the department only where the role does not say it", () => {
    expect(roleWithDepartment("team_lead", "SEO")).toBe("Team Lead · SEO");
    expect(roleWithDepartment("hr", "HR")).toBe("HR");
    expect(roleWithDepartment("employee", null, "No department")).toBe(
      "Employee · No department",
    );
    expect(roleWithDepartment("employee", null)).toBe("Employee");
  });
});
