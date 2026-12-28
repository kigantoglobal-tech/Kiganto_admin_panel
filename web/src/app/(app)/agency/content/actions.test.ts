import { beforeEach, describe, expect, it, vi } from "vitest";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

type Row = Record<string, unknown>;
type Call = { table: string; step: string; args: unknown[] };
const calls: Call[] = [];
let stored: Row | null = null;
let result: { data: unknown; error: unknown };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (name: string, args: unknown) => {
      calls.push({ table: name, step: "rpc", args: [args] });
      return Promise.resolve(result);
    },
    from: (table: string) => {
      const query: Record<string, unknown> = {
        then: (done: (value: unknown) => void) => done(result),
        maybeSingle: async () => ({ data: stored, error: null }),
        single: async () => result,
      };
      for (const step of ["select", "insert", "update", "eq", "is", "neq"])
        query[step] = (...args: unknown[]) => {
          calls.push({ table, step, args });
          return query;
        };
      return query;
    },
  }),
}));

const actions = await import("./actions");

const ID = "33000000-0000-4000-8000-000000000001";
const TEMPLATE = "33000000-0000-4000-8000-0000000000c1";
const BRAND = "b0000000-0000-4000-8000-000000000001";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const sent = (step: string) =>
  calls.filter((c) => c.step === step).map((c) => c.args);

beforeEach(() => {
  calls.length = 0;
  stored = null;
  result = { data: [{ id: ID }], error: null };
  requireMe.mockReset();
  requireMe.mockResolvedValue({ role: "team_lead", person: { id: "p1" } });
});

describe("every action", () => {
  it("asks who is signed in before anything else (G-04)", async () => {
    requireMe.mockRejectedValue(new Error("signed out"));
    const all = Object.entries(actions) as [
      string,
      (state: object, data: FormData) => Promise<unknown>,
    ][];
    expect(all).toHaveLength(17);
    for (const [name, action] of all)
      await expect(action({}, form({ id: ID })), name).rejects.toThrow(
        "signed out",
      );
    expect(calls).toEqual([]);
  });
});

describe("posts", () => {
  it("are added for the person, unless the Team Lead names someone", async () => {
    result = { data: { id: ID }, error: null };
    const values = {
      brand_id: BRAND,
      title: "Soup",
      format: "reel",
      planned_publish_at: "2026-12-24T18:00",
    };
    await actions.createPost({}, form(values));
    expect(sent("insert")[0][0]).toMatchObject({
      owner_id: "p1",
      caption: null,
      designer_id: null,
      planned_publish_at: "2026-12-24T12:30:00.000Z",
    });
  });

  it("from the short form join the day and the time, in India", async () => {
    result = { data: { id: ID }, error: null };
    const values = {
      brand_id: BRAND,
      title: "Soup",
      format: "reel",
      social_account_id: TEMPLATE,
      day: "2026-12-24",
      time: "21:00",
      owner_id: "somebody",
    };
    await actions.createShortPost({}, form(values));
    expect(sent("insert")).toEqual([
      [
        {
          brand_id: BRAND,
          title: "Soup",
          format: "reel",
          social_account_id: TEMPLATE,
          owner_id: "p1",
          planned_publish_at: "2026-12-24T15:30:00.000Z",
        },
      ],
    ]);
    const state = await actions.createShortPost(
      {},
      form({ ...values, day: "2026-02-30", time: "25:00" }),
    );
    expect(state.fields).toEqual({ day: "Pick a day.", time: "Pick a time." });
    expect(sent("insert")).toHaveLength(1);
  });

  it("move only from the status the page showed", async () => {
    await actions.movePost(
      {},
      form({ id: ID, from: "brief", to: "in_production" }),
    );
    expect(sent("update")).toEqual([[{ status: "in_production" }]]);
    expect(sent("eq")).toContainEqual(["status", "brief"]);
    result = { data: [], error: null };
    const state = await actions.movePost(
      {},
      form({ id: ID, from: "brief", to: "in_production" }),
    );
    expect(state.saved).toBeUndefined();
    expect(state.error).toMatch(/has moved on/);
  });

  it("are published only from scheduled, with the database's words when QC is missing", async () => {
    result = {
      data: null,
      error: {
        code: "22023",
        message:
          "content_items: nothing is scheduled or published before QC has passed",
      },
    };
    const state = await actions.publishPost(
      {},
      form({ id: ID, published_url: "", published_at: "" }),
    );
    expect(state.error).toMatch(/^QC has not passed yet/);
    expect(sent("eq")).toContainEqual(["status", "scheduled"]);
    expect(sent("update")[0][0]).toEqual({
      status: "published",
      published_url: null,
      published_at: null,
    });
  });

  it("that went out without QC need a link, and are recorded once", async () => {
    expect(
      (await actions.recordLive({}, form({ id: ID, published_url: "" })))
        .fields,
    ).toEqual({ published_url: "Add the link to the live post." });
    expect(calls).toEqual([]);
    await actions.recordLive(
      {},
      form({ id: ID, published_url: "https://x.test/p/1" }),
    );
    expect(sent("is")).toEqual([["published_at", null]]);
    expect(Object.keys(sent("update")[0][0] as Row)).toEqual([
      "published_url",
      "published_at",
    ]);
  });

  it("save only the changed fields, over the values the form was opened with", async () => {
    stored = {
      title: "Soup",
      format: "reel",
      social_account_id: null,
      planned_publish_at: "2026-12-24T12:30:00+00:00",
      caption: "Newer words of somebody else",
      studio_item_id: null,
      asset_url: null,
      sow_item_id: null,
      updated_at: "v1",
    };
    const opened = {
      title: "Soup",
      format: "reel",
      social_account_id: "",
      planned_publish_at: "2026-12-24T18:00",
      caption: "Old words",
      studio_item_id: "",
      asset_url: "",
      sow_item_id: "",
    };
    const open = (change: Row) =>
      form({
        id: ID,
        ...opened,
        ...Object.fromEntries(
          Object.entries(opened).map(([k, v]) => [`was:${k}`, v]),
        ),
        ...(change as Record<string, string>),
      });
    result = { data: [stored], error: null };
    // Another field: the newer caption is left alone.
    expect((await actions.savePost({}, open({ title: "Soup 2" }))).saved).toBe(
      true,
    );
    expect(sent("update")).toEqual([[{ title: "Soup 2" }]]);
    expect(sent("eq")).toContainEqual(["updated_at", "v1"]);
    // The SOW line it delivers (P2-T04).
    await actions.savePost({}, open({ sow_item_id: TEMPLATE }));
    expect(sent("update").pop()).toEqual([{ sow_item_id: TEMPLATE }]);
    calls.length = 0;
    // The same field: refused, nothing written.
    const refused = await actions.savePost({}, open({ caption: "Mine" }));
    expect(refused).toMatchObject({ stale: true });
    expect(refused.values?.caption).toBe("Mine");
    expect(sent("update")).toHaveLength(0);
  });
});

describe("QC and reviews", () => {
  it("send the answers for the version on the page, in the person's own name", async () => {
    await actions.passQc(
      {},
      form({
        id: ID,
        version: "3",
        template_id: TEMPLATE,
        "question:spelling": "Spelling is right",
        "question:sound": "Works without sound",
        "answer:spelling": "yes",
        "answer:sound": "na",
      }),
    );
    expect(sent("update")).toEqual([
      [
        {
          qc_passed_by: "p1",
          qc_checklist: {
            template_id: TEMPLATE,
            version: 3,
            questions: {
              spelling: "Spelling is right",
              sound: "Works without sound",
            },
            answers: { spelling: "yes", sound: "na" },
          },
        },
      ],
    ]);
  });

  it("need a note for changes, and say the version", async () => {
    const values = { id: ID, version: "3", decision: "changes_requested" };
    expect((await actions.reviewPost({}, form(values))).fields).toEqual({
      note: "Say what to change.",
    });
    result = { data: null, error: null };
    await actions.reviewPost({}, form({ ...values, note: "Logo" }));
    expect(sent("insert")).toEqual([
      [
        {
          record_type: "content_item",
          record_id: ID,
          reviewer_id: "p1",
          decision: "changes_requested",
          note: "Logo",
          content_version: 3,
        },
      ],
    ]);
    result = {
      data: null,
      error: {
        code: "22023",
        message: "reviews: the post is not the one you saw; look at it again",
      },
    };
    expect(
      (await actions.reviewPost({}, form({ ...values, note: "Logo" }))).error,
    ).toMatch(/was changed after you opened it/);
  });
});

describe("accounts and checklists", () => {
  it("say when an account is there already", async () => {
    result = { data: null, error: { code: "23505", message: "x" } };
    const state = await actions.createAccount(
      {},
      form({ brand_id: BRAND, platform: "instagram", handle: "@Demo" }),
    );
    expect(state.error).toMatch(/in the panel already/);
  });

  it("add a checklist that is not in use yet, and take one into use in one step", async () => {
    await actions.createTemplate(
      {},
      form({ name: "Reels", points: "Right size\r\n? Subtitles" }),
    );
    expect(sent("insert")).toEqual([
      [
        {
          name: "Reels",
          applies_to: "content_item",
          active: false,
          items: [
            {
              code: expect.stringMatching(/^right_size_[a-z0-9]{7}$/),
              question: "Right size",
              required: true,
            },
            {
              code: expect.stringMatching(/^subtitles_[a-z0-9]{7}$/),
              question: "Subtitles",
              required: false,
            },
          ],
        },
      ],
    ]);
    result = { data: true, error: null };
    expect(await actions.chooseTemplate({}, form({ id: TEMPLATE }))).toEqual({
      saved: true,
    });
    expect(sent("rpc")).toEqual([[{ p_id: TEMPLATE }]]);
    result = { data: false, error: null };
    expect(
      (await actions.chooseTemplate({}, form({ id: TEMPLATE }))).error,
    ).toBe("You cannot make this change to this checklist.");
  });
});
