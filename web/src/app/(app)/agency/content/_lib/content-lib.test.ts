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
  localTime,
  nextStatuses,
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
  it("gives new points a code of their own, and keeps the codes of the old ones", () => {
    const next = textToPoints(
      "Works without sound\n\nNew: point!\nNew point\n?\nक्या यह सही है",
      items,
    );
    expect(next).toEqual([
      { code: "sound", question: "Works without sound", required: true },
      { code: "new_point", question: "New: point!", required: true },
      { code: "new_point_2", question: "New point", required: true },
      { code: "point", question: "क्या यह सही है", required: true },
    ]);
    for (const { code } of next) expect(code).toMatch(/^[a-z0-9_]{1,40}$/);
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
    expect(parse(Array(41).fill("x").join("\n"))).toBe(false);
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
      { connection_status: "access_removed", last_error: "graph.10" },
      { connection_status: "token_expired", last_error: "graph.190" },
    ]) {
      const { text, tone } = syncText({ ...account, ...more });
      expect(tone).toBe("attention");
      expect(text).not.toMatch(/graph|http|_/);
    }
  });
});
