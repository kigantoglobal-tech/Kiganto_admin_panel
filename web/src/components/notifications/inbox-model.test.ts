import { describe, expect, it } from "vitest";
import type { MessageRow, ThreadRow } from "@/components/threads/model";
import {
  buildInboxRows,
  filterCounts,
  ilikePattern,
  isShortcutTarget,
  matchesSearch,
  passesInboxFilter,
  sortInboxRows,
  step,
} from "./inbox-model";
import type { NotificationRow } from "./model";

const ME = "me";
const NOW = new Date("2026-12-23T10:00:00Z");

function thread(over: Partial<ThreadRow>): ThreadRow {
  return {
    id: over.id ?? crypto.randomUUID(),
    record_type: "kpi",
    record_id: "k1",
    page_key: "kpis",
    anchor: null,
    record_label: "Campaign launch adherence · Karan Mehta",
    type: "question",
    status: "open",
    assignee_id: null,
    due_at: null,
    priority: null,
    created_at: "2026-12-22T10:00:00Z",
    last_message_at: "2026-12-22T10:00:00Z",
    ...over,
  };
}

function message(threadId: string, body: string, at: string): MessageRow {
  return {
    id: crypto.randomUUID(),
    thread_id: threadId,
    author_id: "vikram",
    body,
    kind: "message",
    mentions: null,
    attachments: null,
    created_at: at,
    removed_at: null,
  };
}

const unreadRow = (threadId: string) =>
  ({ id: crypto.randomUUID(), thread_id: threadId }) as NotificationRow;

function fixture() {
  const kpiAssigned = thread({ id: "t1", assignee_id: ME, record_id: "k1" });
  const kpiSecond = thread({ id: "t2", record_id: "k1", status: "resolved" });
  const brandRaised = thread({
    id: "t3",
    record_type: "brand",
    record_id: "b1",
    page_key: "brands",
    record_label: "Aurum Jewels",
    type: "instruction",
    due_at: "2026-12-22T09:00:00Z",
    last_message_at: "2026-12-23T09:00:00Z",
  });
  const pageResolved = thread({
    id: "t4",
    record_type: "page",
    record_id: null,
    page_key: "updates",
    record_label: "Updates",
    type: "note",
    status: "resolved",
    last_message_at: "2026-12-23T09:30:00Z",
  });
  const rows = buildInboxRows({
    threads: [kpiAssigned, kpiSecond, brandRaised, pageResolved],
    raised: new Set(["t3"]),
    latest: new Map([
      [
        "t1",
        message(
          "t1",
          "Studio sent the creatives on Tuesday",
          "2026-12-22T10:00:00Z",
        ),
      ],
      [
        "t3",
        message(
          "t3",
          "Retouching on the last catalogue",
          "2026-12-23T09:00:00Z",
        ),
      ],
    ]),
    unreadByThread: new Map([["t1", [unreadRow("t1"), unreadRow("t1")]]]),
    meId: ME,
    now: NOW,
  });
  return rows;
}

describe("inbox rows", () => {
  it("are one per record, with unread, waiting, raised and overdue", () => {
    const rows = fixture();
    expect(rows).toHaveLength(3);
    const kpi = rows.find((r) => r.key.recordType === "kpi")!;
    expect(kpi.conversation.threads).toHaveLength(2);
    expect(kpi.unread).toBe(2);
    expect(kpi.unreadIds).toHaveLength(2);
    expect(kpi.waiting).toBe(true);
    expect(kpi.latest?.body).toMatch(/Studio/);
    const brand = rows.find((r) => r.key.recordType === "brand")!;
    expect(brand.raised).toBe(true);
    expect(brand.overdue).toBe(true);
    expect(rows.find((r) => r.key.recordType === "page")!.open).toBe(false);
  });

  it("sort unread first, then open before resolved, then newest", () => {
    const sorted = sortInboxRows(fixture()).map((r) => r.key.recordType);
    expect(sorted).toEqual(["kpi", "brand", "page"]);
  });

  it("filter and count (every filter narrows)", () => {
    const rows = fixture();
    expect(filterCounts(rows)).toEqual({
      all: 3,
      unread: 1,
      people: 0,
      waiting: 1,
      raised: 1,
      overdue: 1,
      kpis: 1,
    });
    expect(
      rows.filter((r) => passesInboxFilter(r, "overdue")).map((r) => r.label),
    ).toEqual(["Aurum Jewels"]);
  });
});

describe("search", () => {
  const rows = fixture();
  const ctx = {
    place: "",
    names: [] as string[],
    messageHits: new Set<string>(),
  };
  it("matches record names, people and the last message, ignoring case and accents", () => {
    const brand = rows.find((r) => r.label === "Aurum Jewels")!;
    expect(matchesSearch(brand, "aurum", ctx)).toBe(true);
    expect(matchesSearch(brand, "AURUM jewels", ctx)).toBe(true);
    expect(matchesSearch(brand, "retouching", ctx)).toBe(true);
    expect(
      matchesSearch(brand, "meera", { ...ctx, names: ["Meera Kapoor"] }),
    ).toBe(true);
    expect(matchesSearch(brand, "zebra", ctx)).toBe(false);
    expect(matchesSearch(brand, "", ctx)).toBe(true);
  });
  it("matches message text found in the database", () => {
    const brand = rows.find((r) => r.label === "Aurum Jewels")!;
    expect(
      matchesSearch(brand, "zebra", { ...ctx, messageHits: new Set(["t3"]) }),
    ).toBe(true);
  });
  it("escapes the ilike wildcards", () => {
    expect(ilikePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});

describe("keys", () => {
  function target(tag: string, extra: Record<string, unknown> = {}) {
    return {
      tagName: tag,
      isContentEditable: false,
      closest: () => null,
      ...extra,
    } as unknown as EventTarget;
  }
  const base = { key: "j", ctrlKey: false, metaKey: false, altKey: false };
  it("never fire inside inputs, text areas, selects or editable text", () => {
    expect(isShortcutTarget({ ...base, target: target("INPUT") })).toBe(false);
    expect(isShortcutTarget({ ...base, target: target("TEXTAREA") })).toBe(
      false,
    );
    expect(isShortcutTarget({ ...base, target: target("SELECT") })).toBe(false);
    expect(
      isShortcutTarget({
        ...base,
        target: target("DIV", { isContentEditable: true }),
      }),
    ).toBe(false);
  });
  it("never fire with modifiers or inside a dialog", () => {
    expect(
      isShortcutTarget({ ...base, ctrlKey: true, target: target("BODY") }),
    ).toBe(false);
    expect(
      isShortcutTarget({ ...base, metaKey: true, target: target("BODY") }),
    ).toBe(false);
    expect(
      isShortcutTarget({
        ...base,
        target: target("BUTTON", {
          closest: (s: string) => (s.includes("dialog") ? {} : null),
        }),
      }),
    ).toBe(false);
  });
  it("fire on the page and on list buttons", () => {
    expect(isShortcutTarget({ ...base, target: target("BODY") })).toBe(true);
    expect(isShortcutTarget({ ...base, target: target("BUTTON") })).toBe(true);
  });
  it("J and K stay inside the list", () => {
    expect(step(-1, 1, 3)).toBe(0);
    expect(step(-1, -1, 3)).toBe(2);
    expect(step(2, 1, 3)).toBe(2);
    expect(step(0, -1, 3)).toBe(0);
    expect(step(0, 1, 0)).toBe(-1);
  });
});
