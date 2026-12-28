import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  actionsFor,
  addToDock,
  attachmentsOf,
  badgeName,
  badgeTone,
  buildTimeline,
  canMute,
  canRaiseTyped,
  conversationOf,
  type DbRights,
  defaultReplyTarget,
  editRule,
  goToHref,
  groupConversations,
  initials,
  isOverdue,
  keyId,
  mentionQueryAt,
  mentionsInBody,
  type MessageRow,
  NO_BADGE,
  notificationPreview,
  outlineTargets,
  PAGES,
  type ParticipantRow,
  passesFilter,
  reactionsByMessage,
  type RecordRef,
  removeRule,
  replyRecipients,
  type ThreadRow,
  toldLine,
  withReaction,
} from "./model";

const ME = "a0000000-0000-4000-8000-000000000002";
const OTHER = "a0000000-0000-4000-8000-000000000008";
const THIRD = "a0000000-0000-4000-8000-000000000003";
const BRAND = "b0000000-0000-4000-8000-000000000001";

function thread(over: Partial<ThreadRow> = {}): ThreadRow {
  return {
    id: "t1",
    record_type: "brand",
    record_id: BRAND,
    page_key: "brands",
    anchor: null,
    record_label: "Demo Foods",
    type: "instruction",
    status: "open",
    assignee_id: OTHER,
    due_at: null,
    priority: "normal",
    created_at: "2026-12-21T05:00:00Z",
    last_message_at: "2026-12-21T05:00:00Z",
    ...over,
  };
}

function message(over: Partial<MessageRow> = {}): MessageRow {
  return {
    id: "m1",
    thread_id: "t1",
    author_id: ME,
    body: "Please send the plan",
    kind: "message",
    mentions: null,
    attachments: [],
    created_at: "2026-12-21T05:00:00Z",
    removed_at: null,
    ...over,
  };
}

const RIGHTS: DbRights = {
  is_raiser: false,
  is_assignee: false,
  is_participant: false,
  can_reply: true,
  can_mark_done: false,
  can_resolve: false,
  can_reopen: false,
  can_cancel: false,
  can_reassign: false,
  can_watch: true,
};

describe("conversation keys", () => {
  it("gives a record one conversation, a KPI one per tile and a page one per page", () => {
    expect(keyId(conversationOf(thread({ anchor: "row:x" })))).toBe(
      `brand|${BRAND}||`,
    );
    expect(
      keyId(
        conversationOf(
          thread({ record_type: "kpi", record_id: ME, anchor: "kpi:EMP-01" }),
        ),
      ),
    ).toBe(`kpi|${ME}||kpi:EMP-01`);
    expect(
      keyId(
        conversationOf(
          thread({ record_type: "page", record_id: null, page_key: "brands" }),
        ),
      ),
    ).toBe("page||brands|");
  });

  it("outlines the anchor first, then the record", () => {
    expect(outlineTargets(thread({ anchor: "row:x" }))).toEqual([
      `brand|${BRAND}||row:x`,
      `brand|${BRAND}||`,
    ]);
    expect(outlineTargets(thread())).toEqual([`brand|${BRAND}||`]);
  });

  it("leads Go to to the page of a defect remarked on its project", () => {
    const project = { ...conversationOf(thread()), recordType: "project" };
    expect(goToHref({ ...project, anchor: `defect:${ME}` }, "Store")).toBe(
      `/tech/defects/${ME}`,
    );
    expect(goToHref({ ...project, anchor: "blocker:x" }, "Store")).toBe(
      "/projects",
    );
  });

  it("leads Go to to the exact record, not to its list (audit S-7)", () => {
    const at = (
      recordType: string,
      anchor: string | null,
      ref: RecordRef = {},
    ) =>
      goToHref(
        { recordType, recordId: BRAND, pageKey: null, anchor },
        "X",
        ref,
      );
    const brand = { slug: "demo-foods" };
    for (const [got, href] of [
      [at("opportunity", null, { code: "OPP-1" }), "/sales/OPP-1"],
      [
        at("opportunity", `sow_item:${ME}`, { code: "OPP-1" }),
        "/sales/OPP-1#sow",
      ],
      [
        at("opportunity", `onboarding_item:${ME}`, { code: "OPP-1" }),
        "/sales/OPP-1#onboarding",
      ],
      // A deal whose code cannot be read: the list, as before.
      [at("opportunity", null), "/sales"],
      [at("project", null, { code: "PRJ-1" }), "/projects/PRJ-1"],
      [at("project", `milestone:${ME}`, { code: "PRJ-1" }), "/projects/PRJ-1"],
      [at("meeting", null), `/calendar/${BRAND}`],
      [at("brand", `sow_item:${ME}`, brand), `/brands/demo-foods?line=${ME}`],
      [
        at("brand", `client_issue:${ME}`, brand),
        `/brands/demo-foods?issue=${ME}`,
      ],
      [at("brand", `seo_site:${ME}`, brand), `/agency/seo/sites/${ME}`],
      [at("brand", `seo_issue:${ME}`, brand), `/agency/seo/issues/${ME}`],
      [at("brand", `seo_keyword:${ME}`, brand), `/agency/seo/keywords/${ME}`],
      [
        at("brand", `influencer_campaign:${ME}`, brand),
        `/agency/influencers/campaigns/${ME}`,
      ],
      [
        at("brand", `campaign_creator:${ME}`, { ...brand, campaign: OTHER }),
        `/agency/influencers/campaigns/${OTHER}/creators/${ME}`,
      ],
      [at("brand", `campaign_creator:${ME}`, brand), "/brands/demo-foods"],
      [at("task", `handoff:${ME}`), `/handoffs/${ME}`],
      [at("task", `blocker:${ME}`), `/blockers/${ME}`],
      [at("brand", `decision:${ME}`, brand), `/decisions/${ME}`],
      [
        goToHref(
          {
            recordType: "page",
            recordId: null,
            pageKey: "creators",
            anchor: `creator:${ME}`,
          },
          "Creators",
        ),
        `/agency/influencers/creators/${ME}`,
      ],
    ])
      expect(got).toBe(href);
  });

  it("leads Go to to the record's page", () => {
    const brand = conversationOf(thread());
    expect(goToHref(brand, "Demo Foods", { slug: "demo-foods" })).toBe(
      "/brands/demo-foods",
    );
    // Rows on a tab of their own (P3-T10).
    for (const [anchor, tab] of [
      ["competitor:c1", "competitors"],
      ["recommendation:r1", "competitors"],
      ["budget_plan:p1", "budget"],
    ])
      expect(
        goToHref({ ...brand, anchor }, "Demo Foods", { slug: "demo-foods" }),
      ).toBe(`/brands/demo-foods?tab=${tab}`);
    expect(goToHref({ ...brand, recordType: "client_report" }, "X")).toBe(
      `/reports/${brand.recordId}`,
    );
    expect(goToHref({ ...brand, recordType: "invoice" }, "INV-1")).toBe(
      `/billing/${brand.recordId}`,
    );
    expect(goToHref({ ...brand, recordType: "task" }, "KG-1001 · Plan")).toBe(
      "/tasks/KG-1001",
    );
    expect(
      goToHref(
        {
          recordType: "kpi",
          recordId: ME,
          pageKey: null,
          anchor: "kpi:EMP-01",
        },
        "x",
      ),
    ).toBe(`/kpis?person=${ME}`);
    expect(
      goToHref(
        { recordType: "page", recordId: null, pageKey: "brands", anchor: null },
        "Brands",
      ),
    ).toBe("/brands");
  });
});

describe("badges", () => {
  it("is hidden with nothing, a count, red when unread, ! when overdue or an escalation", () => {
    expect(badgeTone(NO_BADGE)).toBe("hidden");
    expect(badgeTone({ ...NO_BADGE, open: 2 })).toBe("plain");
    expect(badgeTone({ ...NO_BADGE, open: 2, unread: 1 })).toBe("unread");
    expect(badgeTone({ ...NO_BADGE, open: 1, overdue: true })).toBe("alert");
    expect(badgeTone({ ...NO_BADGE, open: 1, escalation: true })).toBe("alert");
  });

  it("names the badge starting with the visible count", () => {
    expect(badgeName(NO_BADGE, "Demo Foods")).toBe("Remarks on Demo Foods");
    expect(
      badgeName(
        { open: 3, unread: 1, overdue: true, escalation: false },
        "Demo Foods",
      ),
    ).toBe("3 open remarks, 1 unread, overdue, on Demo Foods");
  });
});

describe("the timeline (N18)", () => {
  const t1 = thread({ id: "t1" });
  const t2 = thread({
    id: "t2",
    type: "question",
    created_at: "2026-12-22T05:00:00Z",
  });
  const messages = [
    message({
      id: "m3",
      thread_id: "t2",
      author_id: THIRD,
      body: "Second remark",
      created_at: "2026-12-22T05:00:00Z",
    }),
    message({
      id: "m1",
      thread_id: "t1",
      author_id: ME,
      body: "First",
      created_at: "2026-12-21T05:00:00Z",
    }),
    message({
      id: "m2",
      thread_id: "t1",
      author_id: OTHER,
      body: "Reply",
      created_at: "2026-12-21T06:00:00Z",
    }),
    message({
      id: "m4",
      thread_id: "t1",
      author_id: OTHER,
      body: "Back on the first",
      created_at: "2026-12-22T06:00:00Z",
    }),
  ];
  const items = buildTimeline(
    [t1, t2],
    messages,
    ME,
    new Date("2026-12-22T10:00:00Z"),
  );

  it("puts every message of every remark in time order with day separators", () => {
    expect(items.map((i) => (i.kind === "day" ? i.label : i.id))).toEqual([
      "Yesterday",
      "m1",
      "m2",
      "Today",
      "m3",
      "m4",
    ]);
  });

  it("takes the opening only from the raiser's message when the raiser is known (P1-T09 round 2)", () => {
    // t1 raised by OTHER: ME's m1 (the first message) is a reply, not the opening.
    const raised = buildTimeline(
      [t1, t2],
      messages,
      ME,
      new Date("2026-12-22T10:00:00Z"),
      new Map([["t1", OTHER]]),
    );
    const openings = raised
      .filter((i) => i.kind === "message" && i.opening)
      .map((i) => i.id);
    expect(openings).toContain("m2");
    expect(openings).not.toContain("m1");
  });

  it("marks own messages, each remark's opening and a quote when switching remarks", () => {
    const byId = new Map(
      items.filter((i) => i.kind === "message").map((i) => [i.id, i]),
    );
    expect(byId.get("m1")).toMatchObject({ own: true, opening: true });
    expect(byId.get("m2")).toMatchObject({
      own: false,
      opening: false,
      quote: null,
    });
    expect(byId.get("m3")).toMatchObject({ opening: true });
    expect(byId.get("m4")).toMatchObject({ quote: "First", startsRun: true });
  });
});

describe("replying", () => {
  const participants: ParticipantRow[] = [
    { thread_id: "t1", person_id: ME, role: "raiser" },
    { thread_id: "t1", person_id: OTHER, role: "assignee" },
    { thread_id: "t1", person_id: THIRD, role: "mentioned" },
  ];

  it("replies to the newest open remark the person is in", () => {
    const mine = thread({ id: "t1", last_message_at: "2026-12-20T00:00:00Z" });
    const newer = thread({ id: "t2", last_message_at: "2026-12-22T00:00:00Z" });
    const closed = thread({
      id: "t3",
      status: "resolved",
      last_message_at: "2026-12-23T00:00:00Z",
    });
    expect(
      defaultReplyTarget([mine, newer, closed], participants, ME)?.id,
    ).toBe("t1");
    expect(defaultReplyTarget([closed], participants, ME)?.id).toBe("t3");
  });

  it("tells the raiser, owner and watchers on a typed remark, and only mentions on a note", () => {
    expect(replyRecipients(thread(), participants, ME)).toEqual([OTHER]);
    expect(replyRecipients(thread({ type: "note" }), participants, ME)).toEqual(
      [],
    );
    expect(
      replyRecipients(thread({ type: "note" }), participants, ME, [THIRD]),
    ).toEqual([THIRD]);
    expect(toldLine([])).toMatch(/^Nobody is told/);
    expect(toldLine(["Harish T."])).toBe("Harish T. is told when you send.");
  });

  it("previews the owner's notification as the database words it", () => {
    expect(notificationPreview("instruction", "Bharat T.", "Brands")).toBe(
      "Bharat T. assigned you an instruction on Brands",
    );
    expect(notificationPreview("escalation", "Bharat T.", "Demo Foods")).toBe(
      "Bharat T. raised an escalation to you on Demo Foods",
    );
    expect(notificationPreview("note", "Bharat T.", "Demo Foods")).toBeNull();
  });

  it("is overdue only while open or reopened past the reply-by", () => {
    const now = new Date("2026-12-22T00:00:00Z");
    expect(isOverdue(thread({ due_at: "2026-12-21T00:00:00Z" }), now)).toBe(
      true,
    );
    expect(
      isOverdue(
        thread({ due_at: "2026-12-21T00:00:00Z", status: "answered" }),
        now,
      ),
    ).toBe(false);
    expect(
      isOverdue(thread({ due_at: "2026-12-21T00:00:00Z", type: "note" }), now),
    ).toBe(false);
  });
});

describe("who may start what (N22)", () => {
  it("lets managers, leads, account managers and HR start typed remarks, and employees notes only", () => {
    expect(canRaiseTyped("business_head")).toBe(true);
    expect(canRaiseTyped("account_manager")).toBe(true);
    expect(canRaiseTyped("hr")).toBe(true);
    expect(canRaiseTyped("employee")).toBe(false);
  });
});

describe("buttons from thread_rights (P1-T09 round 2)", () => {
  const resolved = thread({ status: "resolved" });

  it("shows nothing without rights", () => {
    expect(Object.values(actionsFor(resolved, null)).some(Boolean)).toBe(false);
  });

  it("offers Reopen on a resolved remark whenever the database allows it (docs/03 §1)", () => {
    const rights = { ...RIGHTS, can_reopen: true };
    // A watcher who never posted may reopen too: the database decides.
    expect(actionsFor(resolved, rights).reopen).toBe(true);
    expect(actionsFor(resolved, RIGHTS).reopen).toBe(false);
    expect(actionsFor(thread({ status: "open" }), rights).reopen).toBe(false);
  });

  it("offers Not done to the raiser on done, to check, and Resolve as the database says", () => {
    const check = thread({ status: "done_check" });
    expect(
      actionsFor(check, { ...RIGHTS, can_reopen: true, is_raiser: true })
        .notDone,
    ).toBe(true);
    expect(actionsFor(check, { ...RIGHTS, can_reopen: true }).notDone).toBe(
      false,
    );
    expect(
      actionsFor(thread({ status: "reopened" }), {
        ...RIGHTS,
        can_resolve: true,
      }).resolve,
    ).toBe(true);
  });
});

describe("mentions", () => {
  it("finds the @word at the caret", () => {
    expect(mentionQueryAt("Hi @Kav", 7)).toEqual({ query: "Kav", start: 3 });
    expect(mentionQueryAt("mail@x", 6)).toBeNull();
    expect(mentionQueryAt("Hi @Kav there", 13)).toBeNull();
  });

  it("keeps only mentions still in the text", () => {
    const picked = new Map([
      [OTHER, "Harish T."],
      [THIRD, "Chitra T."],
    ]);
    expect(mentionsInBody("Ask @Harish T. today", picked)).toEqual([OTHER]);
  });
});

describe("the Remarks list (N20)", () => {
  const brand = thread({ id: "t1", last_message_at: "2026-12-20T00:00:00Z" });
  const brand2 = thread({
    id: "t2",
    status: "resolved",
    last_message_at: "2026-12-22T00:00:00Z",
  });
  const kpi = thread({
    id: "t3",
    record_type: "kpi",
    record_id: ME,
    anchor: "kpi:EMP-01",
    assignee_id: ME,
    record_label: "On-time delivery · Bharat T.",
    last_message_at: "2026-12-21T00:00:00Z",
  });
  const conversations = groupConversations([brand, brand2, kpi]);

  it("groups remarks into one row per record, newest first", () => {
    expect(conversations.map((c) => c.threads.map((t) => t.id))).toEqual([
      ["t1", "t2"],
      ["t3"],
    ]);
  });

  it("filters", () => {
    const raised = new Set(["t1"]);
    const ids = (f: Parameters<typeof passesFilter>[1]) =>
      conversations
        .filter((c) => passesFilter(c, f, ME, raised))
        .map((c) => c.label);
    expect(ids("kpis")).toEqual(["On-time delivery · Bharat T."]);
    expect(ids("waiting")).toEqual(["On-time delivery · Bharat T."]);
    expect(ids("raised")).toEqual(["Demo Foods"]);
    expect(ids("open")).toHaveLength(2);
  });
});

describe("the dock (N15)", () => {
  const key = (id: string) => ({
    recordType: "brand",
    recordId: id,
    pageKey: null,
    anchor: null,
  });

  it("holds 3 chats; a 4th is refused; the same chat is not added twice", () => {
    let items = [{ key: key("1") }];
    for (const id of ["2", "3"]) {
      const r = addToDock(items, { key: key(id) });
      expect(r.ok).toBe(true);
      items = r.items;
    }
    expect(addToDock(items, { key: key("1") })).toMatchObject({
      ok: true,
      items,
    });
    expect(addToDock(items, { key: key("4") })).toMatchObject({
      ok: false,
      reason: "full",
    });
  });
});

describe("attachments as stored", () => {
  it("keeps {name, path} and https links only, at most 3", () => {
    expect(
      attachmentsOf([
        { name: "a.pdf", path: "thread/x/y/a.pdf" },
        { name: "b", url: "javascript:alert(1)" },
        { name: "c", url: "https://example.test/c" },
        { path: "no-name" },
        "junk",
      ]),
    ).toEqual([
      { name: "a.pdf", path: "thread/x/y/a.pdf" },
      { name: "c", url: "https://example.test/c" },
    ]);
    expect(attachmentsOf(null)).toEqual([]);
  });

  it("makes initials", () => {
    expect(initials("Bharat T.")).toBe("BT");
    expect(initials("")).toBe("?");
  });
});

describe("correcting, removing, reacting (docs/03 §1, §2)", () => {
  const own = (
    over: Partial<MessageRow> = {},
    on: Partial<ThreadRow> = {},
  ) => ({
    message: message(over),
    thread: thread(on),
    own: true,
    opening: true,
  });
  const reply = message({ id: "m2", author_id: OTHER });

  it("a correction: one's own, while the remark is open", () => {
    expect(editRule(own(), [message()])).toBe("yes");
    expect(editRule({ ...own(), own: false }, [])).toBe("no");
    expect(editRule(own({ removed_at: "2026-12-22T05:00:00Z" }), [])).toBe(
      "no",
    );
    expect(editRule(own({}, { status: "resolved" }), [])).toBe("no");
    expect(editRule(own({}, { status: "cancelled" }), [])).toBe("no");
  });

  it("what was asked keeps its wording once somebody answered or it was marked done; a note and a reply do not", () => {
    expect(editRule(own(), [message(), reply])).toMatchObject({
      why: expect.stringContaining("already answered"),
    });
    expect(editRule(own({}, { status: "done_check" }), [])).toHaveProperty(
      "why",
    );
    const takenBack = { ...reply, removed_at: "2026-12-22T05:00:00Z" };
    expect(editRule(own(), [message(), takenBack])).toBe("yes");
    expect(editRule(own({}, { type: "note" }), [reply])).toBe("yes");
    expect(editRule({ ...own(), opening: false }, [reply])).toBe("yes");
  });

  it("a message a task was made from keeps its wording", () => {
    const line = message({
      id: "m9",
      kind: "system",
      attachments: [{ name: "KG-1", url: "/tasks/KG-1", message_id: "m1" }],
    });
    expect(editRule(own({}, { type: "note" }), [line])).toMatchObject({
      why: expect.stringContaining("task or decision"),
    });
    expect(editRule(own({ id: "m5" }, { type: "note" }), [line])).toBe("yes");
  });

  it("a removal: not of what an open remark asks for", () => {
    expect(removeRule(own())).toHaveProperty("why");
    expect(removeRule(own({}, { status: "resolved" }))).toBe("yes");
    expect(removeRule({ ...own(), opening: false })).toBe("yes");
    expect(removeRule({ ...own(), opening: false, own: false })).toBe("no");
  });

  it("reactions: one for each person, with names, without those taken back", () => {
    const people = new Map([
      [OTHER, { id: OTHER, name: "Arun", roleLabel: "" }],
    ]);
    const rows = withReaction(
      [
        { message_id: "m1", person_id: OTHER, emoji: "eyes" },
        { message_id: "m1", person_id: ME, emoji: "ack" },
        { message_id: "m1", person_id: THIRD, emoji: "none" },
      ],
      "m1",
      ME,
      "eyes",
    );
    expect(reactionsByMessage(rows, people, ME).get("m1")).toEqual([
      { id: "eyes", label: "Looking", mine: true, names: ["You", "Arun"] },
    ]);
    expect(withReaction(rows, "m1", ME, null)).toHaveLength(2);
  });

  it("mute: who is in an open remark that is no note", () => {
    const rights = { is_participant: true } as DbRights;
    expect(canMute(thread(), rights)).toBe(true);
    expect(canMute(thread(), { ...rights, is_participant: false })).toBe(false);
    expect(canMute(thread({ type: "note" }), rights)).toBe(false);
    expect(canMute(thread({ status: "resolved" }), rights)).toBe(false);
    expect(canMute(thread(), null)).toBe(false);
  });
});

describe("the pages with remarks of their own", () => {
  it("are those with an owner in the settings (threads.pages())", () => {
    const seed = readFileSync(
      resolve(__dirname, "../../../../supabase/seed/reference.sql"),
      "utf8",
    );
    const owners = /values \('page_owners', '(.*?)'::jsonb/.exec(seed)?.[1];
    expect(Object.keys(PAGES).sort()).toEqual(
      Object.keys(JSON.parse(owners ?? "{}")).sort(),
    );
  });

  it("lead to their page; the closed one to the home of the two who read it", () => {
    expect(PAGES.decisions).toEqual({
      label: "Reviews and decisions",
      href: "/decisions",
    });
    expect(PAGES.depts.href).toBe("/departments");
    expect(PAGES.reviews).toEqual({ label: "Overview", href: "/" });
  });
});
