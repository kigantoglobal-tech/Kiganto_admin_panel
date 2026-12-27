import { describe, expect, it } from "vitest";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import { salesAccess } from "./access";
import { approvalRows, changedKeys } from "./approval-values";
import { salesErrorMessage } from "./errors";
import {
  callSchema,
  contractSchema,
  dealSchema,
  fieldErrors,
  growthPlanSchema,
  moveSchema,
  optionalMoney,
  PROPOSAL_MOVES,
  proposalSchema,
  sowSchema,
  sowSignedSchema,
} from "./schema";
import { SOW_OPEN, sowStep } from "./sow-approval";
import { daysInStage, daysText, nextStage, nextStepFor } from "./stages";

const rolesWith = (flag: keyof ReturnType<typeof salesAccess>) =>
  APP_ROLES.filter((role: AppRole) => salesAccess(role)[flag]).sort();

describe("access (docs/04 §3 and §6)", () => {
  it("opens, edits and hides by role", () => {
    expect(rolesWith("see")).toEqual(
      [
        "account_manager",
        "business_head",
        "finance",
        "founder",
        "sales_exec",
        "sales_head",
        "sales_ops",
      ].sort(),
    );
    expect(rolesWith("edit")).toEqual(
      [
        "account_manager",
        "business_head",
        "founder",
        "sales_exec",
        "sales_head",
        "sales_ops",
      ].sort(),
    );
    expect(rolesWith("seesPrices")).toEqual(
      [
        "account_manager",
        "business_head",
        "finance",
        "founder",
        "sales_head",
      ].sort(),
    );
    expect(salesAccess("finance").seesContacts).toBe(false);
    expect(salesAccess("sales_exec").writesPrices).toBe(true);
    expect(salesAccess("sales_ops").writesPrices).toBe(false);
  });
  it("lets only the Business Head and the Founder approve a SOW (Q-15)", () => {
    expect(rolesWith("approvesSow")).toEqual(["business_head", "founder"]);
    expect(rolesWith("editsSow")).toEqual([
      "account_manager",
      "business_head",
      "founder",
    ]);
    for (const right of [
      "edit",
      "assignOwner",
      "assignManager",
      "writesPrices",
      "editsContracts",
    ] as const)
      expect(rolesWith(right)).toEqual(
        expect.arrayContaining(["business_head", "founder"]),
      );
  });
  it("has no approval step for a proposal", () => {
    expect(PROPOSAL_MOVES).toEqual(["sent", "accepted", "rejected"]);
  });
});

describe("days in stage (G-09, G-10)", () => {
  // 20:00 UTC on 9 January is already 10 January in India.
  const now = new Date("2026-01-12T05:00:00Z");
  it("counts India's calendar days", () => {
    expect(daysInStage("2026-01-09T20:00:00Z", now)).toBe(2);
    expect(daysInStage("2026-01-09T18:00:00Z", now)).toBe(3);
  });
  it("shows a missing date as missing, not as 0", () => {
    expect(daysInStage(null, now)).toBeNull();
    expect(daysText(null)).toBe("Days in stage not recorded");
    expect(daysText(0)).toBe("Since today");
    expect(daysText(1)).toBe("1 day in stage");
  });
});

describe("what to do next after a refusal", () => {
  it.each([
    ["Record the C1 call as completed first.", "#calls"],
    ["Complete the C2 form first. Still empty: Scope.", "#calls"],
    [
      "Record the growth plan and the date it was presented first.",
      "#growth-plan",
    ],
    ["Send the proposal to the client first.", "#proposals"],
    [
      "SOW version 1 is not approved yet. The Business Head or the Founder approves it, then the client signs it.",
      "#sow",
    ],
    [
      "There is a newer proposal than the one in the signed SOW. Write a new SOW version for it.",
      "#sow",
    ],
    [
      "The fee on the contract is not the price approved with SOW version 1. Set the fee back to the approved price, or write a new SOW version.",
      "#contracts",
    ],
    [
      "The pricing model or the performance terms of the contract are not what was approved with SOW version 1. Set them back, or write a new SOW version.",
      "#contracts",
    ],
    [
      "The client rejected the latest proposal version. Send a new version first.",
      "#proposals",
    ],
    [
      "The dates or the length of the contract are not what was approved with SOW version 1. Set them back, or write a new SOW version.",
      "#contracts",
    ],
    [
      "The contract of this deal was taken off or cancelled, or its fee or length was taken out, after SOW version 1 was approved.",
      "#contracts",
    ],
    [
      "Finish the onboarding checklist first. Still open: Signed scope, Contacts.",
      "#onboarding",
    ],
    [
      "There is already a brand with the name of this company. Link the deal to that brand first, or ask the Head of Sales to correct the company name.",
      "#onboarding",
    ],
    [
      "The contract or the SOW of this deal is on another brand than the deal. Link the deal to that brand first.",
      "#onboarding",
    ],
    [
      "Name the Account Manager of this deal first. The brand is created with them.",
      "#details",
    ],
    [
      "No contract recorded. Add the contract of this deal before it becomes active.",
      "#contracts",
    ],
  ])("%s", (message, href) => {
    expect(nextStepFor(message)?.href).toBe(href);
  });
  it("offers the stage that comes first", () => {
    expect(nextStepFor("Move the deal to Pro forma first.")?.stage).toBe(
      "pro_forma",
    );
    expect(nextStepFor("Move the deal to SOW first.")?.stage).toBe("sow");
    expect(nextStepFor("Something else.")).toBeUndefined();
  });
  it("skips the optional negotiation", () => {
    expect(nextStage("proposal")).toBe("pro_forma");
    expect(nextStage("lead")).toBe("contacted");
    expect(nextStage("lost")).toBeNull();
  });
});

describe("errors", () => {
  it("shows the sales database's own sentence", () => {
    const message = "The client has not signed SOW version 2 yet.";
    expect(salesErrorMessage({ code: "P0001", message })).toBe(message);
  });
  it.each([
    {
      code: "42501",
      message: 'new row violates row-level security policy for table "sows"',
    },
    { code: "42501", message: "permission denied for table proposals" },
    { code: "P0001", message: "opportunities.owner_id: docs/04 section 3" },
    { code: "XX000", message: "connection to 10.0.0.1 failed" },
    {},
  ])("never shows a technical message: $message", (error) => {
    expect(salesErrorMessage(error)).not.toMatch(
      /policy|denied|docs|owner_id|10\.0/,
    );
  });
});

describe("forms", () => {
  it("stores rupees as whole paise, and empty as no price (G-08, G-10)", () => {
    expect(optionalMoney.parse("1,25,000")).toBe(12_500_000);
    expect(optionalMoney.parse("999.50")).toBe(99_950);
    expect(optionalMoney.parse("")).toBeNull();
    for (const bad of ["0", "-5", "abc"])
      expect(optionalMoney.safeParse(bad).success).toBe(false);
  });
  it("reads times as India time (G-09)", () => {
    const deal = dealSchema.parse({
      company_name: " Demo Foods ",
      source: "website",
      first_contacted_at: "2026-01-05T10:30",
      services_interested: "",
    });
    expect(new Date(deal.first_contacted_at ?? "").toISOString()).toBe(
      "2026-01-05T05:00:00.000Z",
    );
    expect(deal.company_name).toBe("Demo Foods");
    expect(deal.services_interested).toBeNull();
    expect(deal.contact_email).toBeNull();
  });
  it("asks why a deal is lost and when to follow up", () => {
    const errors = (value: object) => {
      const result = moveSchema.safeParse(value);
      return result.success ? {} : fieldErrors(result.error.issues);
    };
    expect(errors({ stage: "lost", lost_reason: "  " })).toHaveProperty(
      "lost_reason",
    );
    expect(errors({ stage: "nurture" })).toHaveProperty("nurture_until");
    expect(errors({ stage: "lost", lost_reason: "Price" })).toEqual({});
  });
  it("needs who and when for a completed call, and no future time", () => {
    const base = { status: "completed", scheduled_at: "2026-01-05T10:30" };
    const result = callSchema.safeParse(base);
    expect(
      result.success ? {} : Object.keys(fieldErrors(result.error.issues)),
    ).toEqual(["held_at", "owner_id"]);
    expect(
      callSchema.safeParse({
        ...base,
        status: "scheduled",
        held_at: "2999-01-01T10:00",
      }).success,
    ).toBe(false);
  });
  it("needs a presented date once a growth plan is presented", () => {
    const plan = { status: "presented", proposed_actions: "Ads" };
    expect(growthPlanSchema.safeParse(plan).success).toBe(false);
    expect(
      growthPlanSchema.safeParse({ ...plan, presented_on: "2026-01-05" })
        .success,
    ).toBe(true);
  });
  it("takes https links only", () => {
    for (const bad of ["javascript:alert(1)", "http://example.com/a", "file"])
      expect(proposalSchema.safeParse({ file_url: bad }).success).toBe(false);
    expect(
      proposalSchema.parse({ file_url: "https://example.com/a" }).file_url,
    ).toBe("https://example.com/a");
  });
  it("keeps the dates of a SOW and a contract in order", () => {
    expect(
      sowSchema.safeParse({ start_on: "2026-02-01", end_on: "2026-01-01" })
        .success,
    ).toBe(false);
    expect(
      contractSchema.safeParse({
        pricing_model: "retainer",
        start_on: "2026-02-01",
        end_on: "2026-01-01",
      }).success,
    ).toBe(false);
  });
  it("needs a date, a signatory and a file for a signed SOW", () => {
    const result = sowSignedSchema.safeParse({
      signed_on: "",
      client_signatory: "",
      signed_file_url: "",
    });
    expect(
      result.success
        ? []
        : Object.keys(fieldErrors(result.error.issues)).sort(),
    ).toEqual(["client_signatory", "signed_file_url", "signed_on"]);
  });
});

describe("what the approver of a SOW sees", () => {
  const seen = {
    version: 1,
    file_url: "https://example.com/sow.pdf",
    start_on: "2026-02-01",
    end_on: null,
    monthly_value: 12_500_000,
    value: null,
    services: ["social_media"],
    below_billing_rule: true,
    items: [
      {
        service: "social_media",
        deliverable: "Reels",
        quantity_per_month: 12,
        unit: null,
      },
    ],
    something_new: "kept in view",
  };
  const names = { social_media: "Social media management" };
  const row = (key: string) =>
    approvalRows(seen, names).find((item) => item.key === key);

  it("shows every value, also one it does not know", () => {
    expect(
      approvalRows(seen, names)
        .map((item) => item.key)
        .sort(),
    ).toEqual(Object.keys(seen).sort());
    expect(row("something_new")?.lines).toEqual(["kept in view"]);
    expect(row("monthly_value")?.lines[0]).toContain("1,25,000");
    expect(row("value")?.lines).toEqual(["No price yet"]);
    expect(row("services")?.lines).toEqual(["Social media management"]);
    expect(row("items")?.lines[0]).toContain("Deliverable: Reels");
    expect(row("start_on")?.lines[0]).toContain("2026");
    expect(row("below_billing_rule")?.lines).toEqual(["Below the minimum"]);
  });
  describe("the contract next to the price and the dates", () => {
    const lines = (contract: object, key: string) =>
      approvalRows({ ...seen, ...contract }, names).find(
        (item) => item.key === key,
      );
    it("says there is no contract yet, not that there is no price", () => {
      const none = {
        contract_monthly_fee: null,
        contract_one_time_fee: null,
        contract_fee_differs: null,
        contract_pricing: [],
        contract_pricing_differs: null,
        contract_terms: [],
        contract_term_differs: null,
      };
      expect(
        Object.keys(none).map((key) => lines(none, key)?.lines.join()),
      ).toEqual([
        "No contract fee yet",
        "No contract fee yet",
        "No contract fee yet",
        "No contract yet",
        "No contract yet",
        "No contract yet",
        "No contract yet",
      ]);
      expect(lines(none, "contract_fee_differs")?.warn).toBe(false);
    });
    it("shows its fees and its terms, and warns when they differ", () => {
      const contract = {
        contract_monthly_fee: 9_000_000,
        contract_one_time_fee: 0,
        contract_fee_differs: true,
        contract_pricing: [
          { pricing_model: "retainer", performance_terms: null },
          {
            pricing_model: "performance",
            performance_terms: { rate: 10, basis: "ad_spend_pct" },
          },
        ],
        contract_pricing_differs: true,
        contract_terms: [
          { start_on: "2027-02-01", end_on: "2027-07-31", term_months: 6 },
          { start_on: "2027-02-01", end_on: null, term_months: null },
        ],
        contract_term_differs: true,
      };
      expect(lines(contract, "contract_monthly_fee")?.lines[0]).toContain(
        "90,000",
      );
      const terms = lines(contract, "contract_terms")?.lines ?? [];
      expect(terms).toHaveLength(2);
      expect(terms[0]).toMatch(/2027 to .*2027, 6 months$/);
      expect(terms[1]).toMatch(/2027 to no end date, months not set$/);
      // Terms that are missing are said to be missing, before anybody approves.
      expect(
        lines(
          { contract_pricing: [{ pricing_model: "hybrid" }] },
          "contract_pricing",
        )?.lines,
      ).toEqual(["Hybrid, performance terms not recorded yet"]);
      expect(lines(contract, "contract_pricing")?.lines).toEqual([
        "Retainer",
        "Performance, performance terms 10% of ad spend",
      ]);
      for (const key of [
        "contract_fee_differs",
        "contract_pricing_differs",
        "contract_term_differs",
      ]) {
        expect(lines(contract, key)?.warn).toBe(true);
        expect(lines(contract, key)?.lines[0]).toMatch(/^Different: /);
      }
    });
    it("puts the contract's fee and term right after the approved ones", () => {
      const keys = approvalRows({
        contract_term_differs: false,
        contract_terms: [],
        contract_fee_differs: false,
        contract_monthly_fee: 1,
        term_months: 6,
        start_on: "2027-02-01",
        end_on: null,
        monthly_value: 1,
      }).map((item) => item.key);
      expect(keys).toEqual([
        "monthly_value",
        "contract_monthly_fee",
        "contract_fee_differs",
        "start_on",
        "end_on",
        "term_months",
        "contract_terms",
        "contract_term_differs",
      ]);
    });
  });
  it("marks only what changed", () => {
    expect(
      changedKeys(seen, { ...seen, monthly_value: 10_000_000 }, names),
    ).toEqual(["monthly_value"]);
  });
  it("names every step of a SOW", () => {
    expect(sowStep("in_review").label).toBe("Waiting for approval");
    expect(SOW_OPEN).not.toContain("signed");
  });
});
