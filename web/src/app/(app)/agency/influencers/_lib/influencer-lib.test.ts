import { describe, expect, it } from "vitest";
import { ENUM_VALUES } from "@/lib/enums";
import { influencerErrorMessage } from "./errors";
import {
  type EntryRights,
  feeTotal,
  followUpDue,
  holdsContact,
  HTTPS_LINK,
  movesFor,
  outreachStage,
  rateCard,
  REACH_BANDS,
  rightsState,
} from "./model";
import {
  assessSchema,
  contactSchema,
  feeSchema,
  logOutreachSchema,
  newCampaignSchema,
  newCreatorSchema,
  rateCardOf,
  updateOutreachSchema,
} from "./schema";

const ID = "e2e57000-0000-4000-8000-000000000001";
const NOBODY: EntryRights = {
  write: false,
  client: false,
  teamLead: false,
  lead: false,
};
const EMPLOYEE = { ...NOBODY, write: true };
const TEAM_LEAD = { ...EMPLOYEE, teamLead: true, lead: true };
const AM = { ...NOBODY, client: true };
/** An open campaign and a creator in use, with nothing agreed yet. */
const USABLE = { fee: null, due_on: null, open: true, blocked: false };
const to = (
  status: Parameters<typeof movesFor>[0]["status"],
  rights: EntryRights,
  facts: Partial<Parameters<typeof movesFor>[0]> = {},
) => movesFor({ ...USABLE, status, ...facts }, rights).moves.map((m) => m.to);

describe("the pipeline (docs/02 F13)", () => {
  it("offers a reader nothing at any status", () => {
    for (const status of ENUM_VALUES.creator_status)
      expect(movesFor({ ...USABLE, status, fee: 0 }, NOBODY)).toEqual({
        moves: [],
        needs: [],
      });
  });

  it("offers the Account Manager only the client's answer", () => {
    const offered = ENUM_VALUES.creator_status.filter(
      (status) => to(status, AM, { fee: 0 }).length > 0,
    );
    expect(offered.sort()).toEqual(["accepted", "rejected", "submitted"]);
    expect(to("submitted", AM)).toEqual(["accepted", "rejected"]);
    expect(to("accepted", AM)).toEqual(["submitted"]);
  });

  it("holds a step back until what it rests on is there, and says what", () => {
    expect(to("accepted", TEAM_LEAD)).not.toContain("contracted");
    expect(
      movesFor({ ...USABLE, status: "accepted" }, TEAM_LEAD).needs,
    ).toEqual(["The Team Lead agrees the fee before the contract."]);
    // A fee of 0 is an agreed fee, not a missing one.
    expect(to("accepted", EMPLOYEE, { fee: 0 })).toContain("contracted");
    expect(to("contracted", EMPLOYEE)).not.toContain("content_due");
    expect(to("contracted", EMPLOYEE, { due_on: "2027-01-05" })).toContain(
      "content_due",
    );
    expect(to("content_received", EMPLOYEE)).not.toContain("approved");
    expect(to("content_received", TEAM_LEAD)).toContain("approved");
  });

  it("leaves going live to the form that takes the link", () => {
    expect(to("approved", TEAM_LEAD)).toEqual([
      "content_received",
      "cancelled",
    ]);
  });
});

describe("who may be put forward (review S-1)", () => {
  it("offers no way back in, and no acceptance, for a creator marked do not use", () => {
    const blocked = { fee: 0, blocked: true };
    expect(to("cancelled", TEAM_LEAD, blocked)).toEqual([]);
    expect(to("rejected", TEAM_LEAD, blocked)).toEqual([]);
    expect(to("submitted", TEAM_LEAD, blocked)).toEqual([
      "rejected",
      "cancelled",
    ]);
    expect(to("submitted", AM, blocked)).toEqual(["rejected"]);
    expect(
      movesFor({ ...USABLE, status: "cancelled", blocked: true }, EMPLOYEE)
        .needs,
    ).toEqual([
      "This creator is marked do not use, so they cannot be put forward.",
    ]);
  });

  it("takes no client answer and nobody back once the campaign is over", () => {
    const over = { fee: 0, open: false };
    expect(to("submitted", AM, over)).toEqual([]);
    expect(to("cancelled", EMPLOYEE, over)).toEqual([]);
    expect(to("submitted", EMPLOYEE, over)).toEqual(["cancelled"]);
    expect(to("live", EMPLOYEE, over)).toEqual(["paid"]);
  });
});

describe("usage rights", () => {
  it("covers the last day, warns for 30 days, and never calls a missing date fine", () => {
    const today = "2026-12-26";
    expect(rightsState(null, today)).toBe("missing");
    expect(rightsState("2026-12-25", today)).toBe("ended");
    expect(rightsState("2026-12-26", today)).toBe("soon");
    expect(rightsState("2027-01-25", today)).toBe("soon");
    expect(rightsState("2027-01-26", today)).toBe("running");
  });
});

describe("outreach", () => {
  it("is waiting, replied or closed; a follow-up is due from its day until an outcome", () => {
    expect(outreachStage({ responded: null, outcome: null })).toBe("waiting");
    expect(outreachStage({ responded: true, outcome: null })).toBe("replied");
    expect(outreachStage({ responded: false, outcome: "No answer" })).toBe(
      "closed",
    );
    const due = (follow_up_on: string | null, outcome: string | null = null) =>
      followUpDue({ follow_up_on, outcome }, "2026-12-26");
    expect([due("2026-12-25"), due("2026-12-26"), due("2026-12-27")]).toEqual([
      true,
      true,
      false,
    ]);
    expect(due(null)).toBe(false);
    expect(due("2026-12-25", "Agreed")).toBe(false);
  });

  it("refuses contact details in the outcome, which more people read (docs/04 §6)", () => {
    for (const words of [
      "write to asha@creators.test",
      "call 00000 71001",
      "+00 (0000) 071-001",
    ])
      expect(holdsContact(words), words).toBe(true);
    for (const words of ["@asha said yes", "2 reels for 1,25,000 in 2027"])
      expect(holdsContact(words), words).toBe(false);
    const parsed = updateOutreachSchema.safeParse({
      id: ID,
      outcome: "call 0000071001",
    });
    expect(parsed.success).toBe(false);
  });

  it("is about nothing, a brand or a campaign", () => {
    const about = (value: string) =>
      logOutreachSchema.safeParse({
        creator_id: ID,
        channel: "email",
        about: value,
      }).success;
    expect([about(""), about(`brand:${ID}`), about(`campaign:${ID}`)]).toEqual([
      true,
      true,
      true,
    ]);
    expect([about("brand:x"), about(`person:${ID}`)]).toEqual([false, false]);
  });
});

describe("money and numbers", () => {
  it("adds only agreed fees and counts the missing ones (G-08, G-10)", () => {
    expect(
      feeTotal([
        { status: "contracted", fee: 1_500_000 },
        { status: "accepted", fee: null },
        { status: "shortlisted", fee: 0 },
        { status: "cancelled", fee: 900 },
        { status: "rejected", fee: null },
      ]),
    ).toEqual({ total: 1_500_000, without: 1, counted: 2 });
  });

  it("stores rupees as whole paise, keeps an empty fee missing and refuses the rest", () => {
    const fee = (value: string) => feeSchema.safeParse({ id: ID, fee: value });
    expect(fee("15,000.50").data?.fee).toBe(1_500_050);
    expect(fee("0").data?.fee).toBe(0);
    expect(fee(" ").data?.fee).toBeNull();
    expect(fee("-5").success).toBe(false);
    expect(fee("12.345").success).toBe(false);
  });

  it("keeps rate card formats the form does not show, and drops an emptied one", () => {
    const stored = rateCard({ reel: 100, live: 700, junk: "x", part: 1.5 });
    expect(stored).toEqual({ reel: 100, live: 700 });
    const none = {
      rate_reel: null,
      rate_story: null,
      rate_post: null,
      rate_video: null,
    };
    expect(rateCardOf({ ...none, rate_story: 0 }, stored)).toEqual({
      live: 700,
      story: 0,
    });
    expect(rateCardOf(none)).toBeNull();
  });

  it("bands every follower count once", () => {
    for (const n of [0, 9_999, 10_000, 99_999, 100_000, 1_000_000, 9e9])
      expect(
        REACH_BANDS.filter(
          (b) => b.min !== null && n >= b.min && (b.below ?? Infinity) > n,
        ),
        String(n),
      ).toHaveLength(1);
  });

  it("takes a score from 1 to 5 with one decimal", () => {
    const score = (internal_score: string) =>
      assessSchema.safeParse({ id: ID, internal_score, status: "active" });
    expect(score("4.5").data?.internal_score).toBe(4.5);
    expect(score("").data?.internal_score).toBeNull();
    for (const bad of ["0", "5.1", "4.55", "x"])
      expect(score(bad).success, bad).toBe(false);
  });
});

describe("creators and campaigns", () => {
  const creator = {
    name: "Fixture creator",
    handle: "@fixture",
    platform: "instagram",
    sector_id: ID,
  };
  it("takes a handle, not an address or a link", () => {
    expect(newCreatorSchema.safeParse(creator).success).toBe(true);
    for (const handle of ["a@b.test", "https://x.test/a", "two words", "@"])
      expect(
        newCreatorSchema.safeParse({ ...creator, handle }).success,
        handle,
      ).toBe(false);
  });

  it("takes no phone number or email address in what everybody reads (review S-2)", () => {
    const words = "Riya 00000 43210 riya@mail.test";
    for (const field of ["name", "city", "handle"])
      for (const value of [words, "0000043210", "riya@mail.test"])
        expect(
          newCreatorSchema.safeParse({ ...creator, [field]: value }).success,
          `${field}: ${value}`,
        ).toBe(false);
    const campaign = (name: string) =>
      newCampaignSchema.safeParse({ brand_id: ID, name }).success;
    expect(campaign("Launch, call 0000043210")).toBe(false);
    expect(campaign("Launch 2027, 10 Jan to 12 Feb")).toBe(true);
  });

  it("allows only plain https links (G-07)", () => {
    for (const ok of ["https://insta.example/a?hl=en", "https://x.test"])
      expect(HTTPS_LINK.test(ok), ok).toBe(true);
    for (const bad of [
      "http://x.test",
      "javascript:alert(1)",
      "https://user:pass@x.test/a",
      "https://x.test/a b",
    ])
      expect(HTTPS_LINK.test(bad), bad).toBe(false);
  });

  it("checks the contact fields and keeps empty ones missing", () => {
    expect(contactSchema.parse({ id: ID })).toEqual({
      id: ID,
      contact_email: null,
      contact_phone: null,
      manager_name: null,
    });
    const bad = contactSchema.safeParse({
      id: ID,
      contact_email: "asha",
      contact_phone: "ring me",
      manager_name: "Asha, 0000071001",
    });
    expect(bad.error?.issues.map((i) => i.path[0])).toEqual([
      "contact_email",
      "contact_phone",
      "manager_name",
    ]);
  });

  it("ends a campaign on or after its start", () => {
    const campaign = (end_on: string) =>
      newCampaignSchema.safeParse({
        brand_id: ID,
        name: "Launch",
        start_on: "2027-01-10",
        end_on,
      }).success;
    expect([campaign("2027-01-10"), campaign("2027-01-09")]).toEqual([
      true,
      false,
    ]);
  });
});

describe("influencerErrorMessage", () => {
  it("never repeats what the database said (G-06, docs/04 §6)", () => {
    const leak = "Key (platform, handle)=(instagram, @fixture) already exists.";
    expect(
      influencerErrorMessage({ code: "23505", message: leak }, "creator"),
    ).toBe(
      "This creator is already in the list: the same handle on the same platform.",
    );
    expect(
      influencerErrorMessage(
        { code: "XX000", message: "asha@creators.test" },
        "creator",
      ),
    ).toBe("The creator could not be saved. Try again in a moment.");
  });
});
