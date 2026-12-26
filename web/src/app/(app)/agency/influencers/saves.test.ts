import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FormState } from "./_lib/form-state";
import {
  assessStart,
  campaignStart,
  contactStart,
  feeStart,
  outreachStart,
  planStart,
  profileStart,
  resultsStart,
  rightsStart,
  type Start,
} from "./_lib/start";

// Two people with the same page open (review M-1). The database here is one
// row that updates as PostgREST does: only where every eq still holds.

vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => ({ role: "team_lead", person: { id: "p1" } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

type Row = Record<string, unknown>;
const db = {
  row: {} as Row,
  version: 0,
  writes: [] as Row[],
  /** Runs once between the read and the write of a save. */
  between: null as null | (() => void),
  /** What the policies answer. */
  allowed: true,
};
/** Somebody else's save. */
function other(change: Row) {
  db.row = { ...db.row, ...change, updated_at: `v${++db.version}` };
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      const where: [string, unknown][] = [];
      let patch: Row | null = null;
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          where.push([column, value]);
          return query;
        },
        update: (change: Row) => {
          patch = change;
          return query;
        },
        maybeSingle: async () => {
          const data = { ...db.row };
          db.between?.();
          db.between = null;
          return { data, error: null };
        },
        then: (done: (value: unknown) => void) => {
          const holds =
            db.allowed && where.every(([c, v]) => db.row[c] === v) && patch;
          if (holds) {
            db.writes.push(patch!);
            other(patch!);
          }
          done({ data: holds ? [{ ...db.row }] : [], error: null });
        },
      };
      return query;
    },
  }),
}));

const actions = await import("./actions");
type Save = (state: FormState, form: FormData) => Promise<FormState>;

const ID = "e2e57000-0000-4000-8000-000000000001";
const SECTOR = "e2e57000-0000-4000-8000-0000000000a1";
const ROW: Row = {
  id: ID,
  name: "Fixture",
  handle: "@fixture",
  platform: "instagram",
  profile_url: null,
  sector_id: SECTOR,
  categories: ["snacks", "home"],
  city: null,
  followers: 45_000,
  avg_views: null,
  engagement_rate: 4.5,
  rate_card: { reel: 1_500_000, live: 700 },
  internal_score: null,
  status: "active",
  contact_email: "fixture@creators.test",
  contact_phone: null,
  manager_name: null,
  responded: false,
  follow_up_on: null,
  outcome: null,
  objective: "Reach",
  budget: null,
  start_on: null,
  end_on: null,
  owner_id: null,
  deliverables: "2 reels\r\n1 story",
  due_on: "2027-01-05",
  received_on: null,
  fee: 1_500_000,
  live_url: "https://social.example/p/1",
  reach: null,
  engagements: null,
  clicks: null,
  leads: null,
  disclosure_ok: null,
  usage_rights_until: "2027-06-30",
  rights_doc_url: null,
};

beforeEach(() => {
  db.version = 0;
  db.row = { ...ROW, updated_at: "v0" };
  db.writes = [];
  db.between = null;
  db.allowed = true;
});

/** What the browser sends: every field, and what each was opened with. */
function sent(opened: Start, typed: Start, extra: Start = {}) {
  const form = new FormData();
  form.set("id", ID);
  const now = { ...opened, ...typed };
  for (const [name, value] of Object.entries(now))
    // A box that is not ticked is not sent.
    if (!(name === "responded" && value === "")) form.set(name, value);
  for (const [name, value] of Object.entries(opened))
    form.set(`was:${name}`, value);
  for (const [name, value] of Object.entries(extra)) form.set(name, value);
  return form;
}

type AnyStart = (row: never) => Start;
const start = (from: unknown) => (from as AnyStart)(db.row as never);

/** Per save: a field one person types in, the same field changed by another, and another field of the row. */
const SAVES: [string, Save, unknown, Start, Row, Row][] = [
  [
    "saveProfile",
    actions.saveProfile,
    profileStart,
    { city: "Pune" },
    { city: "Delhi" },
    { followers: 90_000 },
  ],
  [
    "saveContact",
    actions.saveContact,
    contactStart,
    { contact_phone: "+00 5700100" },
    { contact_phone: "+00 5700200" },
    { contact_email: "new@creators.test" },
  ],
  [
    "saveAssessment",
    actions.saveAssessment,
    assessStart,
    { internal_score: "4.5" },
    { internal_score: 2 },
    { status: "do_not_use" },
  ],
  [
    "updateOutreach",
    actions.updateOutreach,
    outreachStart,
    { follow_up_on: "2027-01-10" },
    { follow_up_on: "2027-01-20" },
    { responded: true, responded_at: "2026-12-26T05:00:00Z" },
  ],
  [
    "saveCampaign",
    actions.saveCampaign,
    campaignStart,
    { objective: "Sales" },
    { objective: "Leads" },
    { status: "cancelled" },
  ],
  [
    "savePlan",
    actions.savePlan,
    planStart,
    { due_on: "2027-01-09" },
    { due_on: "2027-01-07" },
    { deliverables: "3 reels" },
  ],
  [
    "saveFee",
    actions.saveFee,
    feeStart,
    { fee: "20000" },
    { fee: 900 },
    { deliverables: "3 reels" },
  ],
  [
    "saveResults",
    actions.saveResults,
    resultsStart,
    { reach: "5,000" },
    { reach: 100 },
    { live_url: "https://social.example/p/2", disclosure_ok: true },
  ],
  [
    "saveRights",
    actions.saveRights,
    rightsStart,
    { rights_doc_url: "https://drive.example/mine" },
    { rights_doc_url: "https://drive.example/theirs" },
    { usage_rights_until: "2027-01-10" },
  ],
];

describe.each(SAVES)(
  "%s from a form opened earlier",
  (name, save, from, typed, sameField, otherField) => {
    // A creator's status and a campaign's are two different lists.
    const status = name === "saveCampaign" ? "planning" : "active";
    beforeEach(() => {
      db.row.status = status;
    });
    it("keeps what somebody else saved in the other fields", async () => {
      const opened = start(from);
      other(otherField);
      const state = await save({}, sent(opened, typed));
      expect(state.saved).toBe(true);
      expect(db.row).toMatchObject(otherField);
      expect(db.writes.map(Object.keys)).toEqual([Object.keys(typed)]);
      // The form goes on from the row as it is now, the other person's change included.
      expect(state.stored).toEqual(start(from));
    });

    it("refuses over the same field, keeps what was typed, and hands back the row", async () => {
      const opened = start(from);
      other(sameField);
      const form = sent(opened, typed);
      const state = await save({}, form);
      expect(db.writes).toEqual([]);
      expect(state).toMatchObject({ stale: true, values: typed });
      expect(state.saved).toBeUndefined();
      expect(state.error).toMatch(/^Somebody changed this since you opened/);
      expect(state.latest).toEqual(start(from));
      // Pressing Save again does not get around it.
      expect((await save(state, form)).stale).toBe(true);
      expect(db.writes).toEqual([]);
    });

    it("compares again when the row moves between its read and its write", async () => {
      const opened = start(from);
      db.between = () => other(sameField);
      expect((await save({}, sent(opened, typed))).stale).toBe(true);
      expect(db.writes).toEqual([]);
      db.row = { ...ROW, status, updated_at: "v0" };
      db.between = () => other({ something_else: 1 });
      expect((await save({}, sent(opened, typed))).saved).toBe(true);
    });

    it("writes nothing when nothing was changed, whatever is stored now", async () => {
      const opened = start(from);
      other(sameField);
      const state = await save({}, sent(opened, {}));
      expect(state).toEqual({
        note: "Nothing was changed, so nothing was saved.",
      });
      expect(db.writes).toEqual([]);
    });
  },
);

describe("the rest of saving", () => {
  it("says the person may not, when the row stays as it is and is not written", async () => {
    const opened = start(feeStart);
    db.allowed = false;
    const state = await actions.saveFee({}, sent(opened, { fee: "1" }));
    expect(state.error).toBe("You cannot make this change to this creator.");
    expect(state.stale).toBeUndefined();
  });

  it("does not set a follow-up on a contact somebody closed meanwhile", async () => {
    const opened = start(outreachStart);
    other({ outcome: "Said no" });
    const state = await actions.updateOutreach(
      {},
      sent(opened, { follow_up_on: "2027-01-10" }),
    );
    expect(state.stale).toBe(true);
    expect(db.writes).toEqual([]);
  });

  it("changes one rate and keeps the others, also a rate the form does not show", async () => {
    const opened = start(profileStart);
    other({ rate_card: { reel: 1_500_000, story: 200, live: 700 } });
    await actions.saveProfile({}, sent(opened, { rate_reel: "20,000" }));
    expect(db.writes).toEqual([
      { rate_card: { reel: 2_000_000, story: 200, live: 700 } },
    ]);
  });

  it("does not take a browser's line breaks for a change", async () => {
    const opened = start(planStart);
    const form = sent(opened, { due_on: "2027-01-09" });
    form.set("deliverables", "2 reels\n1 story");
    expect((await actions.savePlan({}, form)).saved).toBe(true);
    expect(db.writes).toEqual([{ due_on: "2027-01-09" }]);
  });

  it("checks the disclosure of the post the person saw only", async () => {
    const check = (seen: string) => {
      const form = sent({ disclosure: "" }, { disclosure: "yes" }, { seen });
      return actions.saveDisclosure({}, form);
    };
    expect((await check("https://social.example/p/0")).stale).toBe(true);
    expect((await check("https://social.example/p/1")).saved).toBe(true);
    expect(db.writes).toEqual([{ disclosure_ok: true }]);
  });

  it("approves the deliverables the page showed only", async () => {
    const approve = (deliverables: string) => {
      const form = new FormData();
      const step = { id: ID, from: "content_received", to: "approved" };
      for (const [k, v] of Object.entries({ ...step, deliverables }))
        form.set(k, v);
      return actions.moveEntry({}, form);
    };
    db.row.status = "content_received";
    expect((await approve("2 reels")).error).toMatch(/has changed since/);
    db.between = () => other({ deliverables: "nothing" });
    expect((await approve("2 reels\n1 story")).error).toMatch(/has changed/);
    expect(db.writes).toEqual([]);
    expect((await approve("nothing")).saved).toBe(true);
    expect(db.writes).toEqual([{ status: "approved", approved: true }]);
  });
});
