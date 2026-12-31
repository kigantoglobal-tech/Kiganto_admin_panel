import { describe, expect, it } from "vitest";
import {
  chatAbout,
  type ChatMessage,
  chatPreview,
  chatRow,
  chatTimeline,
  type Colleague,
  findColleagues,
  groupProblem,
  lastChange,
  mergeMessages,
  quoteOf,
  summaryOf,
} from "./model";

const ME = "p1";
const message = (over: Partial<ChatMessage>): ChatMessage => ({
  id: "m1",
  chat_id: "c1",
  author_id: "p2",
  body: "Hello",
  kind: "message",
  mentions: null,
  attachments: null,
  reply_to_id: null,
  created_at: "2026-12-30T05:00:00.000001+00:00",
  updated_at: "2026-12-30T05:00:00.000001+00:00",
  removed_at: null,
  ...over,
});
const row = {
  id: "c1",
  kind: "direct" as const,
  name: "Jai T.",
  muted: false,
  is_owner: false,
  member_count: 2,
  unread: 3,
  called: false,
  last_read_at: "",
  last_at: "2026-12-30T05:00:00Z",
  last_author_id: "p2",
  last_author: "Jai T.",
  last_body: "See you\nat 4",
  last_removed: false,
  person_id: "p2",
  person_role: "employee" as const,
  person_department: "SEO",
  person_avatar: "",
  person_here: true,
};

describe("a chat in the list", () => {
  it("says who wrote what, and who the other one is", () => {
    const chat = summaryOf(row);
    expect(chatPreview(chat, ME)).toMatch(/^Jai: See you\s+at 4$/);
    expect(chatPreview(chat, "p2")).toMatch(/^You: /);
    expect(chatAbout(chat)).toBe("Employee · SEO");
    expect(chatAbout(summaryOf({ ...row, person_here: false }))).toBe(
      "Has left the company",
    );
    expect(chatPreview(summaryOf({ ...row, last_removed: true }), ME)).toBe(
      "Jai: Message removed",
    );
  });
  it("a group has its number of people; without a message it says so", () => {
    const chat = summaryOf({
      ...row,
      kind: "group",
      name: "Diwali plan",
      member_count: 1,
      last_author_id: null as unknown as string,
    });
    expect(chatAbout(chat)).toBe("Group · 1 person");
    expect(chatPreview(chat, ME)).toBe("No messages yet");
    expect(chat.person).toBeNull();
  });
  it("a muted chat counts nothing", () => {
    expect(chatRow(summaryOf(row)).unread).toBe(3);
    expect(chatRow(summaryOf({ ...row, muted: true })).unread).toBe(0);
  });
  it("but for a mention, also one that a correction made", () => {
    const called = { ...row, called: true };
    expect(chatRow(summaryOf({ ...called, muted: true })).unread).toBe(1);
    expect(chatRow(summaryOf({ ...called, unread: 0 })).unread).toBe(1);
    expect(chatRow(summaryOf(called)).unread).toBe(3);
  });
});

describe("the messages", () => {
  it("a line for each day in India, runs of one person, own ones on the right", () => {
    const items = chatTimeline(
      [
        message({
          id: "m3",
          author_id: ME,
          created_at: "2026-12-30T19:00:00Z",
        }),
        message({ id: "m1", created_at: "2026-12-30T18:00:00Z" }),
        message({ id: "m2", created_at: "2026-12-30T18:01:00Z" }),
        message({
          id: "s1",
          kind: "system",
          body: "Asha left.",
          created_at: "2026-12-30T18:02:00Z",
        }),
      ],
      ME,
      new Date("2026-12-31T06:00:00Z"),
    );
    expect(
      items.map((i) =>
        i.kind === "message"
          ? `${i.id} ${i.own ? "own" : "other"} ${i.startsRun}`
          : i.kind === "day"
            ? i.label
            : i.text,
      ),
    ).toEqual([
      "Yesterday",
      "m1 other true",
      "m2 other false",
      "Asha left.",
      "Today",
      "m3 own true",
    ]);
  });
  it("what changed replaces, what is new comes last, what is further back stays out", () => {
    const shown = [
      message({ id: "m2", created_at: "2026-12-30T05:00:00Z" }),
      message({ id: "m3", created_at: "2026-12-30T06:00:00Z" }),
    ];
    const next = mergeMessages(shown, [
      message({ id: "m1", created_at: "2026-12-29T05:00:00Z", body: "old" }),
      message({ id: "m4", created_at: "2026-12-30T07:00:00Z" }),
      message({ id: "m2", created_at: "2026-12-30T05:00:00Z", body: "new" }),
    ]);
    expect(next.map((m) => `${m.id} ${m.body}`)).toEqual([
      "m2 new",
      "m3 Hello",
      "m4 Hello",
    ]);
  });
  it("is read again from the latest change", () => {
    expect(
      lastChange([
        message({ updated_at: "2026-12-30T09:00:00Z" }),
        message({ updated_at: "2026-12-30T07:00:00Z" }),
      ]),
    ).toBe("2026-12-30T09:00:00Z");
    expect(lastChange([])).toBeNull();
  });
  it("quotes what it answers, never what was removed", () => {
    expect(quoteOf(message({}), "Jai T.")).toBe("Jai T.: Hello");
    expect(quoteOf(message({ removed_at: "x", body: "" }), "Jai T.")).toBe(
      "Jai T.: Message removed",
    );
    expect(quoteOf(undefined, "Someone")).toBe("An earlier message");
  });
});

describe("who is picked", () => {
  const people: Colleague[] = [
    { id: "a", name: "Asha Isha", about: "", words: "asha isha hr" },
    { id: "b", name: "Isha T.", about: "", words: "isha t. team lead seo" },
  ];
  it("every word is found, a first name before the rest", () => {
    expect(findColleagues(people, " isha ").map((p) => p.id)).toEqual([
      "b",
      "a",
    ]);
    expect(findColleagues(people, "seo isha").map((p) => p.id)).toEqual(["b"]);
    expect(findColleagues(people, "")).toHaveLength(2);
  });
  it("a group needs a name and somebody else", () => {
    expect(groupProblem("Plan", 0)).toMatch(/Pick who/);
    expect(groupProblem("  ", 2)).toMatch(/name/);
    expect(groupProblem("x".repeat(81), 2)).toMatch(/under 81/);
    expect(groupProblem("Plan", 100)).toMatch(/up to 100/);
    expect(groupProblem("Plan", 99)).toBeNull();
  });
});
