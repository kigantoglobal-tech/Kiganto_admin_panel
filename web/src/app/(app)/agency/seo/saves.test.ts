import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FormState, Start } from "../_lib/form-state";
import { issueStart, keywordStart, siteStart } from "./_lib/start";

// Two people with the same page open. The database here is one row that
// updates as PostgREST does: only where every eq still holds.

vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => ({ role: "team_lead", person: { id: "p1" } }),
}));
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

type Row = Record<string, unknown>;
const db = {
  row: {} as Row,
  version: 0,
  writes: [] as Row[],
  inserts: [] as Row[],
  error: null as null | { code: string; message: string },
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
        update: (row: Row) => {
          patch = row;
          return query;
        },
        insert: (row: Row) => {
          db.inserts.push(row);
          return query;
        },
        single: async () =>
          db.error
            ? { data: null, error: db.error }
            : { data: { id: "new" }, error: null },
        maybeSingle: async () => ({ data: { ...db.row }, error: null }),
        then: (done: (value: unknown) => void) => {
          const holds = where.every(([c, v]) => db.row[c] === v) && patch;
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

const ID = "e2e56000-0000-4000-8000-000000000001";
const ROW: Row = {
  id: ID,
  domain: "example.com",
  gsc_property: "sc-domain:example.com",
  ga4_property_id: null,
  owner_id: null,
  keyword: "assam tea",
  url: null,
  target_position: 10,
  priority: false,
  active: true,
  current_position: null,
  title: "Slow pages",
  severity: "medium",
  agreed_for_month: "2026-12-01",
  due_on: null,
  found_on: "2026-12-01",
  status: "open",
  fixed_on: null,
};
beforeEach(() => {
  db.version = 0;
  db.row = { ...ROW, updated_at: "v0" };
  db.writes = [];
  db.inserts = [];
  db.error = null;
  revalidatePath.mockClear();
});

/** What the browser sends: every field, and what each was opened with. */
function sent(opened: Start, typed: Start) {
  const form = new FormData();
  form.set("id", ID);
  for (const [name, value] of Object.entries({ ...opened, ...typed }))
    // A box that is not ticked is not sent.
    if (!(name === "priority" && value === "")) form.set(name, value);
  for (const [name, value] of Object.entries(opened))
    form.set(`was:${name}`, value);
  return form;
}

/** The answer to the question the page asked. */
function yes(form: FormData, value: string) {
  form.set("confirm", value);
  return form;
}

const SAVES: [string, Save, (row: never) => Start, Start, Row, Row, Row][] = [
  [
    "saveSite",
    actions.saveSite,
    siteStart,
    { ga4_property_id: "123456789" },
    { ga4_property_id: "123456789" },
    { ga4_property_id: "999999999" },
    { owner_id: ID },
  ],
  [
    "saveKeyword",
    actions.saveKeyword,
    keywordStart,
    { target_position: "3" },
    { target_position: 3 },
    { target_position: 5 },
    { priority: true },
  ],
  [
    "saveIssue",
    actions.saveIssue,
    issueStart,
    { status: "in_progress" },
    { status: "in_progress" },
    { status: "fixed", fixed_on: "2026-12-20" },
    { due_on: "2027-01-10" },
  ],
];
describe.each(SAVES)(
  "%s from a form opened earlier",
  (_name, save, from, typed, written, sameField, otherField) => {
    const start = () => from(db.row as never);
    it("keeps what somebody else saved in the other fields", async () => {
      const opened = start();
      other(otherField);
      const state = await save({}, sent(opened, typed));
      expect(state.saved).toBe(true);
      expect(db.writes).toEqual([written]);
      expect(db.row).toMatchObject(otherField);
      expect(state.stored).toEqual(start());
      expect(revalidatePath).toHaveBeenCalledWith("/agency/seo", "layout");
    });
    it("refuses over the same field, and hands back the row", async () => {
      const opened = start();
      other(sameField);
      const state = await save({}, sent(opened, typed));
      expect(state).toMatchObject({ stale: true, latest: start() });
      expect(state.values).toMatchObject(typed);
      expect(db.writes).toEqual([]);
    });
  },
);

describe("the rest of saving", () => {
  it("a property is not saved for a website that was changed meanwhile", async () => {
    const opened = siteStart(db.row as never);
    other({ domain: "other.com", gsc_property: null });
    const state = await actions.saveSite(
      {},
      yes(
        sent(opened, { gsc_property: "https://www.example.com/" }),
        "example.com https://www.example.com/ ",
      ),
    );
    expect(state.stale).toBe(true);
    expect(db.writes).toEqual([]);
  });

  it("asks before a property loses its numbers, and saves only what was asked", async () => {
    db.row = { ...db.row, ga4_property_id: "123456789" };
    const opened = siteStart(db.row as never);
    const save = (typed: Start, answer?: string) => {
      const form = sent(opened, typed);
      return actions.saveSite({}, answer ? yes(form, answer) : form);
    };
    const off = await save({ ga4_property_id: "" });
    expect(off.saved).toBeUndefined();
    expect(off.ask?.question).toMatch(/^Empty Google Analytics' numbers for/);
    expect(off.ask?.question).toMatch(/only when a property is entered again/);
    expect(off.values?.ga4_property_id).toBe("");
    const both = await save({ gsc_property: "", ga4_property_id: "" });
    expect(both.ask?.question).toMatch(
      /^Empty Search Console's numbers and keyword positions and Google Analytics' numbers/,
    );
    // Google Analytics is read for one address.
    expect(
      (await save({ domain: "example.co", gsc_property: "" })).ask?.question,
    ).toMatch(/Google Analytics/);
    // The answer to one question is not the answer to another.
    expect(
      (await save({ gsc_property: "", ga4_property_id: "" }, off.ask!.value))
        .ask,
    ).toBeDefined();
    expect(db.writes).toEqual([]);
    expect((await save({ ga4_property_id: "" }, off.ask!.value)).saved).toBe(
      true,
    );
    expect(db.writes).toEqual([{ ga4_property_id: null }]);
  });

  it("asks nothing for the same property written another way, or when there was none", async () => {
    const opened = siteStart(db.row as never);
    const state = await actions.saveSite(
      {},
      sent(opened, {
        gsc_property: " SC-Domain:Example.com",
        ga4_property_id: "123456789",
      }),
    );
    expect(state.ask).toBeUndefined();
    expect(state.saved).toBe(true);
  });

  it("a position typed again is sent again, also when it is the same number", async () => {
    db.row = { ...db.row, current_position: 4, gsc_property: null };
    const opened = keywordStart(db.row as never);
    const state = await actions.saveKeyword(
      {},
      sent(opened, { current_position: "4" }),
    );
    expect(state.saved).toBe(true);
    expect(db.writes).toEqual([{ current_position: 4 }]);
    expect(state.stored?.current_position).toBe("");
  });

  it("the month is stored as its first day, and only when it changed", async () => {
    const opened = issueStart(db.row as never);
    await actions.saveIssue({}, sent(opened, { agreed_for_month: "2027-01" }));
    expect(db.writes).toEqual([{ agreed_for_month: "2027-01-01" }]);
  });

  it("adds a keyword; a refusal keeps what was typed and tells why", async () => {
    const form = new FormData();
    form.set("site_id", ID);
    form.set("keyword", "New  Word");
    expect(await actions.addKeyword({}, form)).toEqual({ saved: true });
    expect(db.inserts).toEqual([
      {
        site_id: ID,
        keyword: "new word",
        url: null,
        target_position: 10,
        priority: false,
      },
    ]);
    db.error = {
      code: "23505",
      message: 'duplicate key "seo_keywords_site_id_keyword_key"',
    };
    const again = await actions.addKeyword({}, form);
    expect(again.error).toBe("This keyword is in the list already.");
    expect(again.values?.keyword).toBe("New  Word");
    db.error = {
      code: "42501",
      message: "new row violates row-level security",
    };
    expect((await actions.addKeyword({}, form)).error).toMatch(
      /^You cannot add a keyword for this brand/,
    );
  });
});
