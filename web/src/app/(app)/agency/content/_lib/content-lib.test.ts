import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { contentErrorMessage } from "./errors";
import {
  answeredPoints,
  calendarRange,
  checkPoints,
  type ContentStatus,
  daysOf,
  fromLocalTime,
  isOverdue,
  isPostLine,
  localTime,
  monthPlans,
  needsAccount,
  nextStatuses,
  nextStep,
  type PlanLine,
  type PlanPost,
  pointsToText,
  type PostState,
  qcSkipped,
  STATUSES,
  syncText,
  textToPoints,
} from "./model";
import {
  accountSchema,
  liveSchema,
  newPostSchema,
  postSchema,
  templateSchema,
} from "./schema";

const MIGRATION = readFileSync(
  resolve(
    process.cwd(),
    "../supabase/migrations/20261226180000_33_content.sql",
  ),
  "utf8",
);
const ID = "33000000-0000-4000-8000-000000000001";

const post = (
  status: ContentStatus,
  more: Partial<PostState> = {},
): PostState => ({
  status,
  qc_passed_at: "2027-03-01T10:00:00Z",
  client_approved_at: "2027-03-01T10:00:00Z",
  published_at: status === "published" ? "2027-03-01T10:00:00Z" : null,
  ...more,
});

describe("the statuses", () => {
  it("are the database's, move for move", () => {
    const body = MIGRATION.match(
      /function private\.content_next_statuses[\s\S]*?\$\$;/,
    )![0];
    for (const status of STATUSES) {
      const allowed = body
        .match(new RegExp(`when '${status}' then '\\{([a-z_,]*)\\}'`))![1]
        .split(",");
      expect(
        nextStatuses(post(status), { lead: true, internal: false }).sort(),
        status,
      ).toEqual(allowed.sort());
    }
  });

  it("offer nothing past internal review without QC, to anyone", () => {
    const unchecked = post("internal_review", { qc_passed_at: null });
    for (const lead of [true, false])
      for (const internal of [true, false])
        expect(nextStatuses(unchecked, { lead, internal })).not.toEqual(
          expect.arrayContaining(["approved"]),
        );
    expect(nextStatuses(unchecked, { lead: true, internal: false })).toEqual([
      "in_production",
      "cancelled",
    ]);
  });

  it("leave cancelling, opening again and going on without the client to the lead side", () => {
    const own = { lead: false, internal: false };
    expect(nextStatuses(post("idea"), own)).toEqual(["brief"]);
    expect(nextStatuses(post("cancelled"), own)).toEqual([]);
    expect(nextStatuses(post("published"), own)).toEqual([]);
    const noAnswer = post("client_review", { client_approved_at: null });
    expect(nextStatuses(noAnswer, own)).toEqual(["internal_review"]);
    expect(nextStatuses(noAnswer, { lead: true, internal: false })).toContain(
      "approved",
    );
    expect(
      nextStatuses(post("internal_review", { client_approved_at: null }), {
        lead: false,
        internal: true,
      }),
    ).toEqual(["approved", "in_production"]);
  });

  it("wait while a post is live without QC", () => {
    const live = post("in_production", {
      qc_passed_at: null,
      published_at: "2027-03-01T10:00:00Z",
    });
    expect(nextStatuses(live, { lead: true, internal: false })).toEqual([]);
    expect(qcSkipped(live)).toBe(true);
    expect(qcSkipped(post("scheduled", { qc_passed_at: null }))).toBe(true);
    expect(qcSkipped(post("scheduled"))).toBe(false);
    expect(qcSkipped(post("internal_review", { qc_passed_at: null }))).toBe(
      false,
    );
  });

  it("do not schedule a post without its account, but a blog post", () => {
    const own = { lead: true, internal: false };
    expect(nextStatuses(post("approved"), { ...own, account: false })).toEqual([
      "client_review",
      "internal_review",
      "cancelled",
    ]);
    const none = { social_account_id: null };
    expect(needsAccount({ format: "reel", ...none })).toBe(true);
    expect(needsAccount({ format: "blog", ...none })).toBe(false);
    expect(needsAccount({ format: "reel", social_account_id: ID })).toBe(false);
  });

  it("say when a planned post did not go out", () => {
    const at = { planned_publish_at: "2027-03-02T10:00:00Z" };
    const now = new Date("2027-03-02T10:01:00Z");
    expect(isOverdue({ ...post("approved"), ...at }, now)).toBe(true);
    expect(isOverdue({ ...post("cancelled"), ...at }, now)).toBe(false);
    expect(isOverdue({ ...post("published"), ...at }, now)).toBe(false);
  });
});

describe("the calendar", () => {
  it("shows a month in whole weeks from Monday, and a list of the month itself", () => {
    const month = calendarRange("month", "2026-12-24");
    expect(month).toMatchObject({
      from: "2026-11-30",
      to: "2027-01-03",
      month: "2026-12",
      previous: "2026-11-01",
      next: "2027-01-01",
    });
    expect(daysOf(month)).toHaveLength(35);
    expect(calendarRange("list", "2026-12-24")).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    // February that starts on a Monday and has four weeks.
    expect(daysOf(calendarRange("month", "2027-02-10"))).toHaveLength(28);
  });

  it("shows a week from Monday to Sunday, also on its edges", () => {
    for (const day of ["2026-12-21", "2026-12-24", "2026-12-27"])
      expect(calendarRange("week", day)).toMatchObject({
        from: "2026-12-21",
        to: "2026-12-27",
        previous: "2026-12-14",
        next: "2026-12-28",
      });
  });

  it("reads and shows times in India", () => {
    expect(fromLocalTime("2026-12-24T00:15")).toBe("2026-12-23T18:45:00.000Z");
    expect(localTime("2026-12-23T18:45:00+00:00")).toBe("2026-12-24T00:15");
    expect(fromLocalTime("tomorrow")).toBeNull();
    expect(localTime(null)).toBe("");
  });
});

describe("the checklist editor", () => {
  const items = [
    { code: "spelling", question: "Spelling is right", required: true },
    { code: "sound", question: "Works without sound", required: false },
  ];
  it("is one point per line, and comes back as it was", () => {
    expect(pointsToText(items)).toBe(
      "Spelling is right\n? Works without sound",
    );
    expect(textToPoints(pointsToText(items), items)).toEqual(items);
  });
  it("never gives a code to other words", () => {
    // The first letters are the same, or none of them is Latin: still different points.
    const text = [
      "The client gave written consent for the faces",
      "The client gave written consent for the prices and the offer",
      "क्या चेहरे सही हैं",
      "क्या दाम सही हैं",
      "Works without sound",
      "Works without sound",
    ];
    const points = textToPoints(text.join("\n\n"), items);
    expect(points).toHaveLength(5);
    expect(new Set(points.map((p) => p.code)).size).toBe(5);
    for (const { code } of points) expect(code).toMatch(/^[a-z0-9_]{1,40}$/);
    // What was there keeps its code; another order changes nothing.
    expect(points[4].code).toBe("sound");
    const turned = textToPoints([...text].reverse().join("\n"), items);
    for (const p of points)
      expect(turned.find((t) => t.question === p.question)?.code).toBe(p.code);
    // Other words in the place of old ones get another code.
    expect(
      textToPoints("Spelling is wrong", items).map((p) => p.code),
    ).not.toContain("spelling");
  });
  it("leaves out what is no point", () => {
    expect(checkPoints(["logo", null, { code: 1 }, items[0]])).toEqual([
      items[0],
    ]);
    expect(checkPoints({ a: 1 })).toEqual([]);
    expect(answeredPoints(null)).toEqual([]);
  });
  it("needs a point that has to be yes, and at most 40", () => {
    const parse = (points: string) =>
      templateSchema.safeParse({ id: ID, name: "x", points }).success;
    expect(parse("One")).toBe(true);
    expect(parse("? One")).toBe(false);
    expect(parse("  \n ")).toBe(false);
    expect(
      parse(Array.from({ length: 41 }, (_, i) => `x${i}`).join("\n")),
    ).toBe(false);
  });
});

describe("what the forms send", () => {
  it("keeps an empty field empty", () => {
    expect(
      postSchema.parse({
        id: ID,
        title: " Soup ",
        format: "reel",
        social_account_id: "",
        planned_publish_at: "2026-12-24T18:00",
        caption: " ",
        studio_item_id: "",
        asset_url: "",
        sow_item_id: "",
      }),
    ).toEqual({
      id: ID,
      title: "Soup",
      format: "reel",
      social_account_id: null,
      planned_publish_at: "2026-12-24T12:30:00.000Z",
      caption: null,
      studio_item_id: null,
      asset_url: null,
      sow_item_id: null,
    });
    expect(accountSchema.parse({ handle: "@x" })).toMatchObject({
      posts_per_month_target: null,
      owner_id: null,
    });
  });
  it("takes https links only", () => {
    for (const url of [
      "http://x.test/a",
      "javascript:alert(1)",
      "https://user:pass@x.test/",
      "//x.test",
    ])
      expect(
        liveSchema.safeParse({ id: ID, published_url: url }).success,
        url,
      ).toBe(false);
  });
  it("needs a brand, a title, a format and a time", () => {
    const result = newPostSchema.safeParse({
      brand_id: "",
      title: "",
      format: "",
      planned_publish_at: "",
    });
    expect(result.error?.issues.map((i) => i.path[0]).sort()).toEqual([
      "brand_id",
      "format",
      "planned_publish_at",
      "title",
    ]);
  });
});

describe("words for the database's refusals", () => {
  it("there are some for every message of the guards", () => {
    const general = [
      contentErrorMessage({ code: "42501" }, "post"),
      contentErrorMessage({ code: "22023" }, "post"),
    ];
    const messages = [
      ...MIGRATION.matchAll(
        /message = '((?:content_items|reviews|qc_templates|social_accounts)[^']*(?:''[^']*)*)'/g,
      ),
    ].map((m) => m[1].replaceAll("''", "'"));
    expect(messages.length).toBeGreaterThan(40);
    const plain = messages.filter((message) =>
      general.includes(contentErrorMessage({ code: "22023", message }, "post")),
    );
    // Only what no form can cause.
    expect(plain).toEqual([
      "qc_templates: what a checklist is for does not change",
      "qc_templates: a checklist is for a post, an ad creative or a studio item",
      "content_items: a post stays on its brand; cancel it and file it on the other one",
      "content_items: the checklist is stored when QC passes; to take QC back, ask for changes",
      "content_items: the client's answer is recorded as a review",
      "content_items: save the post first, then check it",
      "content_items: QC is passed in your own name",
      "content_items: a published post has a time",
      "content_items: a cancelled post is not live; open it again first",
      "reviews: a recorded review of a post is not edited; record a new one",
      "reviews: a post is approved with the QC checklist",
    ]);
  });
  it("never repeats what the database said", () => {
    expect(
      contentErrorMessage(
        { code: "XX000", message: "secret detail of a@b.test" },
        "post",
      ),
    ).toBe("The post could not be saved. Try again in a moment.");
  });
});

describe("an account's sync", () => {
  const account = {
    platform: "instagram" as const,
    connection_status: "connected",
    last_synced_at: "2026-12-24T21:00:00Z",
    last_error: null,
  };
  it("is said in plain words, with no error code", () => {
    expect(syncText(account).text).toBe("Read every night");
    expect(syncText({ ...account, platform: "x" }).text).toBe(
      "Not read automatically",
    );
    expect(
      syncText({
        ...account,
        connection_status: "request_sent",
        last_synced_at: null,
      }).text,
    ).toBe("Not read yet");
    for (const more of [
      { last_error: "http_404" },
      { last_error: "graph.100" },
      { last_error: "unusable_rows" },
      { connection_status: "access_removed", last_error: "graph.10" },
      { connection_status: "token_expired", last_error: "graph.190" },
    ]) {
      const { text, tone } = syncText({ ...account, ...more });
      expect(tone).toBe("attention");
      expect(text).not.toMatch(/graph|http|_|rows/);
    }
  });
});

describe("the next step on a day card", () => {
  const WHO = {
    write: true,
    teamLead: true,
    answers: true,
    internal: false,
    mine: false,
  };
  const reel = (status: ContentStatus, more: Partial<PostState> = {}) => ({
    ...post(status, more),
    format: "reel" as const,
    social_account_id: ID,
  });

  it("is never a move the page of the post would not offer", () => {
    let moves = 0;
    for (const status of STATUSES)
      for (const qc_passed_at of [null, "2027-03-01T10:00:00Z"])
        for (const internal of [true, false])
          for (const social_account_id of [null, ID]) {
            const item = {
              ...reel(status, { qc_passed_at }),
              social_account_id,
            };
            const step = nextStep(item, { ...WHO, internal });
            if (!step || !("move" in step)) continue;
            moves++;
            expect(
              nextStatuses(item, {
                lead: false,
                internal,
                account: !needsAccount(item),
              }),
              `${status}, QC ${qc_passed_at}, internal ${internal}`,
            ).toContain(step.move);
          }
    expect(moves).toBeGreaterThan(10);
  });

  it("opens the post where a form is needed", () => {
    expect(nextStep(reel("approved"), WHO)).toEqual({ move: "scheduled" });
    expect(
      nextStep({ ...reel("approved"), social_account_id: null }, WHO),
    ).toMatchObject({ open: "Choose the account" });
    expect(nextStep(reel("scheduled"), WHO)).toMatchObject({
      open: "Mark as published",
    });
    expect(nextStep(reel("client_review"), WHO)).toMatchObject({
      open: "Record the answer",
    });
    expect(nextStep(reel("published"), WHO)).toBeNull();
  });

  it("offers QC to who may do it, also for a post that skipped it", () => {
    const waiting = reel("internal_review", { qc_passed_at: null });
    const skipped = reel("scheduled", { qc_passed_at: null });
    for (const item of [waiting, skipped]) {
      expect(nextStep(item, WHO)).toMatchObject({ open: "Do the QC" });
      expect(nextStep(item, { ...WHO, mine: true })).toBeNull();
      expect(nextStep(item, { ...WHO, teamLead: false })).toBeNull();
    }
  });

  it("gives the Account Manager the client's answer and nothing else", () => {
    const am = { ...WHO, write: false, teamLead: false };
    for (const status of STATUSES)
      expect(nextStep(reel(status), am), status).toEqual(
        status === "client_review"
          ? { open: "Record the answer", hash: "post-reviews" }
          : null,
      );
  });
});

describe("this month, planned against published", () => {
  const DEMO = { slug: "demo", name: "Demo Foods" };
  const line = (more: Partial<PlanLine> = {}): PlanLine => ({
    brand_id: "b1",
    brand_slug: "demo",
    brand_name: "Demo Foods",
    deliverable: "Instagram posts",
    unit: "posts",
    planned_qty: 12,
    total_qty: 5,
    behind: false,
    replaced: false,
    ...more,
  });
  const item = (more: Partial<PlanPost> = {}): PlanPost => ({
    brand_id: "b1",
    status: "published",
    published_at: "2026-12-10T10:00:00Z",
    sow_item_id: "line",
    brand: DEMO,
    ...more,
  });
  const open = (status: ContentStatus) =>
    item({ status, published_at: null, sow_item_id: null });

  it("counts lines in posts, not reports or hours", () => {
    const is = (unit: string | null, deliverable: string) =>
      isPostLine({ unit, deliverable });
    expect(is("posts", "Feed")).toBe(true);
    expect(is("Reels", "Feed")).toBe(true);
    expect(is(null, "8 reels")).toBe(true);
    expect(is("nos", "Stories")).toBe(true);
    expect(is("report", "Monthly report on posts")).toBe(false);
    expect(is("hours", "Replies to posts")).toBe(false);
    expect(is(null, "Community management")).toBe(false);
  });

  it("adds the plan once when a new version of the scope takes over, and both deliveries", () => {
    const [plan] = monthPlans(
      [line({ replaced: true, total_qty: 3 }), line({ total_qty: 2 })],
      [{ brand_id: "b1", posts_per_month_target: 99, brand: DEMO }],
      [open("scheduled"), open("scheduled"), open("idea")],
    );
    expect(plan).toMatchObject({
      from: "sow",
      planned: 12,
      published: 5,
      scheduled: 2,
      inWork: 1,
      toPlan: 4,
    });
  });

  it("takes the social accounts when the SOW has no posts, and says which have no plan", () => {
    const account = (target: number | null) => ({
      brand_id: "b1",
      posts_per_month_target: target,
      brand: DEMO,
    });
    const [plan] = monthPlans(
      [line({ unit: "reports", deliverable: "Report", planned_qty: 1 })],
      [account(10), account(5), account(null)],
      [item(), item({ sow_item_id: null })],
    );
    expect(plan).toMatchObject({
      from: "accounts",
      planned: 15,
      published: 2,
      toPlan: 13,
      unlinked: 0,
      accountsWithout: 1,
    });
  });

  it("keeps missing apart from 0 (G-10)", () => {
    const [uncounted] = monthPlans(
      [line({ total_qty: null })],
      [],
      [item({ sow_item_id: null })],
    );
    // One is out though the SOW counts nothing yet: its place on the calendar is taken.
    expect(uncounted).toMatchObject({
      published: null,
      toPlan: 11,
      unlinked: 1,
    });
    const [unplanned] = monthPlans([], [], [open("brief")]);
    expect(unplanned).toMatchObject({
      from: null,
      planned: null,
      toPlan: null,
      published: 0,
    });
  });

  it("puts who is behind first, then A to Z, a hidden brand last", () => {
    const of = (id: string, name: string, behind = false) =>
      line({ brand_id: id, brand_name: name, behind });
    expect(
      monthPlans(
        [of("1", "Beta"), of("2", "Alpha"), of("3", "Zeta", true)],
        [{ brand_id: "4", posts_per_month_target: 1, brand: null }],
        [],
      ).map((p) => p.brand?.name ?? null),
    ).toEqual(["Zeta", "Alpha", "Beta", null]);
  });
});
