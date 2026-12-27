import { describe, expect, it } from "vitest";
import { ENUM_VALUES } from "@/lib/enums";
import { studioErrorMessage } from "./errors";
import {
  briefMissing,
  changesFiles,
  filesStudioItems,
  HTTPS_LINK,
  isLate,
  nextStages,
  studioAccess,
  withCurrent,
  workedOn,
} from "./model";
import {
  briefSchema,
  categoryCode,
  checkSchema,
  newItemSchema,
  reviewSchema,
} from "./schema";

const ID = "e2e58000-0000-4000-8000-000000000001";
const item = {
  stage: "brief" as const,
  brief_ready: true as boolean | null,
  asset_url: null as string | null,
  approved_by_id: null as string | null,
};

describe("who opens and files (docs/04 §3)", () => {
  it("lets the eight delivery and management roles read, and five file", () => {
    const roles = ENUM_VALUES.app_role;
    expect(roles.filter((r) => !studioAccess(r)).sort()).toEqual(
      [
        "finance",
        "hr",
        "portal_admin",
        "sales_exec",
        "sales_ops",
        "talent",
      ].sort(),
    );
    expect(roles.filter(filesStudioItems).sort()).toEqual([
      "business_head",
      "digital_marketing_head",
      "employee",
      "founder",
      "team_lead",
    ]);
  });
});

describe("the brief", () => {
  const empty = {
    category_id: null,
    shot_list_url: null,
    shoot_date: null,
    location: " ",
  };
  it("names what a shoot and a design still need", () => {
    expect(briefMissing({ type: "photo", ...empty })).toEqual([
      "Category",
      "Brief or shot list link",
      "Shoot date",
      "Location",
    ]);
    expect(briefMissing({ type: "design", ...empty })).toEqual([
      "Category",
      "Brief or shot list link",
    ]);
  });
  it("does not offer production before the brief is ready", () => {
    expect(nextStages({ ...item, brief_ready: false }, true)).toEqual([
      "scheduled",
      "cancelled",
    ]);
    expect(nextStages(item, false)).toEqual([
      "scheduled",
      "shoot_generate",
      "edit",
    ]);
  });
});

describe("stages", () => {
  it("offers Delivered only with approved files", () => {
    const review = {
      ...item,
      stage: "client_review" as const,
      approved_by_id: ID,
    };
    expect(nextStages(review, false)).toEqual(["changes"]);
    expect(
      nextStages({ ...review, asset_url: "https://drive.example/f" }, false),
    ).toEqual(["changes", "delivered"]);
  });
  it("leaves internal review only with an approval, for the lead too", () => {
    const review = {
      ...item,
      stage: "internal_review" as const,
      asset_url: "https://drive.example/f",
    };
    const approved = { ...review, approved_by_id: ID };
    for (const lead of [false, true]) {
      expect(nextStages(review, lead)).not.toContain("client_review");
      expect(nextStages(review, lead)).not.toContain("delivered");
      expect(nextStages(approved, lead)).toEqual(
        expect.arrayContaining(["client_review", "delivered"]),
      );
    }
  });
  it("fixes the files from client review on, and for all once handed over", () => {
    expect(changesFiles("internal_review", false, false)).toBe(true);
    expect(changesFiles("client_review", false, false)).toBe(false);
    expect(changesFiles("client_review", true, false)).toBe(true);
    expect(changesFiles("delivered", false, false)).toBe(false);
    expect(changesFiles("delivered", true, false)).toBe(true);
    expect(changesFiles("delivered", true, true)).toBe(false);
  });
  it("counts the owner and earlier owners as having done the work", () => {
    expect(workedOn({ owner_id: "a", worker_ids: null }, "a")).toBe(true);
    expect(workedOn({ owner_id: "a", worker_ids: ["a", "b"] }, "b")).toBe(true);
    expect(workedOn({ owner_id: "a", worker_ids: ["a"] }, "b")).toBe(false);
  });
  it("lets only the lead re-open delivered and cancelled items", () => {
    for (const stage of ["delivered", "cancelled"] as const) {
      expect(nextStages({ ...item, stage }, false)).toEqual([]);
      expect(nextStages({ ...item, stage }, true)).toHaveLength(1);
    }
  });
  it("is late the day after it was due, until delivered or cancelled", () => {
    const due_on = "2027-03-01";
    expect(isLate({ stage: "edit", due_on }, "2027-03-01")).toBe(false);
    expect(isLate({ stage: "edit", due_on }, "2027-03-02")).toBe(true);
    expect(isLate({ stage: "delivered", due_on }, "2027-03-02")).toBe(false);
    expect(isLate({ stage: "cancelled", due_on }, "2027-03-02")).toBe(false);
  });
});

describe("forms", () => {
  it("takes https links only, with no user name or password (G-07)", () => {
    expect(HTTPS_LINK.test("https://drive.example/a?b=c@d")).toBe(true);
    for (const bad of [
      "http://drive.example/a",
      "https://me:word@drive.example/a",
      "javascript:alert(1)",
      "https://a b",
    ])
      expect(HTTPS_LINK.test(bad)).toBe(false);
  });
  it("keeps empty choices as missing, not as empty text (G-10)", () => {
    const parsed = newItemSchema.parse({
      brand_id: ID,
      title: " Shoot ",
      type: "photo",
      owner_id: ID,
      due_on: "2027-03-01",
      category_id: "",
      shoot_date: "",
      location: "  ",
      shot_list_url: "",
    });
    expect(parsed).toMatchObject({
      title: "Shoot",
      category_id: null,
      shoot_date: null,
      location: null,
      shot_list_url: null,
    });
  });
  it("reads an absent checkbox as off", () => {
    expect(briefSchema.parse({ id: ID, title: "A" }).brief_ready).toBe(false);
  });
  it("asks for a note unless approved, and a reason for rework", () => {
    expect(
      reviewSchema.safeParse({ id: ID, decision: "rejected", note: " " })
        .success,
    ).toBe(false);
    expect(
      reviewSchema.parse({ id: ID, decision: "approved", score: "4" }).score,
    ).toBe(4);
    expect(checkSchema.safeParse({ id: ID, rework: "on" }).success).toBe(false);
  });
  it("makes a category code like the seeded ones", () => {
    expect(categoryCode(" 360° Food & drink! ")).toBe("360_food_drink");
  });
  it("keeps a current choice that left the list", () => {
    const a = { id: "a", label: "A" };
    const b = { id: "b", label: "B" };
    expect(withCurrent([a], b)).toEqual([a, b]);
    expect(withCurrent([a], a)).toEqual([a]);
  });
});

describe("refusals in plain words (G-06)", () => {
  it("explains the database's own messages and nothing else", () => {
    expect(
      studioErrorMessage(
        {
          code: "22023",
          message:
            "studio_items: the brief must be ready before production starts",
        },
        "item",
      ),
    ).toBe("Confirm the brief before production starts.");
    const text = studioErrorMessage(
      { code: "XX000", message: "relation secret_table" },
      "item",
    );
    expect(text).not.toMatch(/secret/);
  });
});
