import { beforeEach, describe, expect, it } from "vitest";
import { clearAllDrafts, clearDraft, readDraft, writeDraft } from "./drafts";

beforeEach(() => localStorage.clear());

describe("drafts (N17)", () => {
  it("keeps a half-written message per conversation until it is sent", () => {
    writeDraft("brand|b1||", "Half a reply");
    writeDraft("brand|b2||", "Another");
    expect(readDraft("brand|b1||")).toBe("Half a reply");
    clearDraft("brand|b1||");
    expect(readDraft("brand|b1||")).toBe("");
    expect(readDraft("brand|b2||")).toBe("Another");
  });

  it("drops an empty draft and clears all on sign-out, leaving other storage alone", () => {
    writeDraft("k", "text");
    writeDraft("k", "   ");
    expect(readDraft("k")).toBe("");
    writeDraft("k", "text");
    localStorage.setItem("kiganto.theme", "night");
    clearAllDrafts();
    expect(readDraft("k")).toBe("");
    expect(localStorage.getItem("kiganto.theme")).toBe("night");
  });
});
