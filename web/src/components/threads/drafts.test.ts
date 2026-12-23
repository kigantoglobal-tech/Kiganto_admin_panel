import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllDrafts,
  clearDraft,
  keepOnlyDraftsOf,
  readDraft,
  writeDraft,
} from "./drafts";

const A = "a0000000-0000-4000-8000-000000000002";
const B = "a0000000-0000-4000-8000-000000000003";

beforeEach(() => localStorage.clear());

describe("drafts (N17)", () => {
  it("keeps a half-written message per conversation until it is sent", () => {
    writeDraft(A, "brand|b1||", "Half a reply");
    writeDraft(A, "brand|b2||", "Another");
    expect(readDraft(A, "brand|b1||")).toBe("Half a reply");
    clearDraft(A, "brand|b1||");
    expect(readDraft(A, "brand|b1||")).toBe("");
    expect(readDraft(A, "brand|b2||")).toBe("Another");
  });

  it("drops an empty draft and clears all on sign-out, leaving other storage alone", () => {
    writeDraft(A, "k", "text");
    writeDraft(A, "k", "   ");
    expect(readDraft(A, "k")).toBe("");
    writeDraft(A, "k", "text");
    localStorage.setItem("kiganto.theme", "night");
    clearAllDrafts();
    expect(readDraft(A, "k")).toBe("");
    expect(localStorage.getItem("kiganto.theme")).toBe("night");
  });

  it("never shows one person's draft to another person on the same browser (review L-1)", () => {
    writeDraft(A, "brand|b1||", "A's half reply");
    expect(readDraft(B, "brand|b1||")).toBe("");
    // An old draft from before drafts were keyed by person.
    localStorage.setItem("kiganto.remarks.draft.brand|b1||", "unkeyed");
    writeDraft(B, "brand|b2||", "B's own");
    keepOnlyDraftsOf(B);
    expect(readDraft(A, "brand|b1||")).toBe("");
    expect(localStorage.getItem("kiganto.remarks.draft.brand|b1||")).toBeNull();
    expect(readDraft(B, "brand|b2||")).toBe("B's own");
  });
});
