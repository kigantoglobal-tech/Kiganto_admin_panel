import { describe, expect, it } from "vitest";
import {
  base64UrlToBytes,
  channelsFor,
  deviceName,
  dockSignature,
  groupNotifications,
  inQuietHours,
  isActive,
  istLocalToDate,
  isVapidPublicKey,
  lineName,
  type NotificationRow,
  notificationHref,
  onBehalfChip,
  reasonChip,
  restoreRows,
  shouldToast,
  snoozeOptions,
} from "./model";

function row(over: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: over.id ?? crypto.randomUUID(),
    kind: "remark_reply",
    reason: "reply",
    title: "Ravi T. replied on Urban Threads",
    body: null,
    link_path: "/brands/urban-threads",
    link_query: null,
    record_type: "brand",
    record_id: null,
    thread_id: "t1",
    alert_id: null,
    actor_id: "ravi",
    priority: "normal",
    group_key: null,
    seen_at: null,
    read_at: null,
    done_at: null,
    snoozed_until: null,
    created_at: "2026-12-23T10:00:00Z",
    ...over,
  };
}

/** An instant given as IST wall time. */
function ist(text: string): Date {
  return new Date(`${text}+05:30`);
}

describe("reason chips", () => {
  it("names the reason in plain words", () => {
    expect(reasonChip(row({ reason: "assigned" }))).toBe("Assigned");
    expect(reasonChip(row({ reason: "mentioned" }))).toBe("Mentioned");
    expect(reasonChip(row({ reason: "watching" }))).toBe("Reply");
    // The amounts of deals go to "watching" too, and nobody replied there.
    expect(reasonChip(row({ kind: "deal_amount", reason: "watching" }))).toBe(
      "Update",
    );
    expect(reasonChip(row({ reason: "escalated" }))).toBe("Escalated");
    for (const kind of [
      "remark_overdue",
      "meeting_conflict",
      "call_claim_needed",
    ])
      expect(reasonChip(row({ kind, reason: "owner" }))).toBe("Alert");
    expect(reasonChip(row({ kind: "alert_raised", reason: "owner" }))).toBe(
      "Alert",
    );
    expect(
      reasonChip(row({ kind: "alert_escalated", reason: "escalated" })),
    ).toBe("Escalated");
    expect(reasonChip(row({ reason: "something_new" }))).toBe("Update");
  });
});

describe("grouping (N5)", () => {
  it("makes one line of rows that share a group_key, newest first, with the count", () => {
    const rows = [1, 2, 3, 4, 5].map((n) =>
      row({
        id: `r${n}`,
        group_key: "thread:t1:reply:1",
        created_at: `2026-12-23T10:0${n}:00Z`,
      }),
    );
    const lines = groupNotifications([
      ...rows,
      row({ id: "other", created_at: "2026-12-23T09:00:00Z" }),
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0].count).toBe(5);
    expect(lines[0].newest.id).toBe("r5");
    expect(lines[0].unread).toBe(true);
    expect(lines[1].count).toBe(1);
  });

  it('says "and N others" when several people did it', () => {
    const names = new Map([
      ["ravi", "Ravi T."],
      ["meera", "Meera K."],
      ["arjun", "Arjun S."],
    ]);
    const lines = groupNotifications(
      [
        row({
          id: "a",
          group_key: "g",
          actor_id: "meera",
          created_at: "2026-12-23T10:01:00Z",
        }),
        row({
          id: "b",
          group_key: "g",
          actor_id: "arjun",
          created_at: "2026-12-23T10:02:00Z",
        }),
        row({
          id: "c",
          group_key: "g",
          actor_id: "ravi",
          created_at: "2026-12-23T10:03:00Z",
        }),
      ],
      names,
    );
    expect(lines[0].title).toBe(
      "Ravi T. and 2 others replied on Urban Threads",
    );
    expect(lineName(lines[0], "just now")).toBe(
      "Reply. Ravi T. and 2 others replied on Urban Threads, 3 updates, unread, just now",
    );
  });

  it("keeps rows without a group_key apart", () => {
    expect(groupNotifications([row(), row()])).toHaveLength(2);
  });
});

describe("active rows", () => {
  const now = new Date("2026-12-23T10:00:00Z");
  it("hides done rows and rows snoozed into the future", () => {
    expect(isActive(row(), now)).toBe(true);
    expect(isActive(row({ done_at: "2026-12-23T09:00:00Z" }), now)).toBe(false);
    expect(isActive(row({ snoozed_until: "2026-12-23T11:00:00Z" }), now)).toBe(
      false,
    );
    expect(isActive(row({ snoozed_until: "2026-12-23T09:59:00Z" }), now)).toBe(
      true,
    );
  });
});

describe("quiet hours (IST, the same rule as delivery.in_quiet)", () => {
  it("runs over midnight when the start is after the end (the 21:00 to 08:00 default)", () => {
    expect(inQuietHours(ist("2026-12-23T22:30:00"), "21:00", "08:00")).toBe(
      true,
    );
    expect(
      inQuietHours(ist("2026-12-23T07:59:00"), "21:00:00", "08:00:00"),
    ).toBe(true);
    expect(inQuietHours(ist("2026-12-23T08:00:00"), "21:00", "08:00")).toBe(
      false,
    );
    expect(inQuietHours(ist("2026-12-23T14:00:00"), null, null)).toBe(false);
    expect(inQuietHours(ist("2026-12-23T23:00:00"), null, null)).toBe(true);
  });
  it("is a plain window when the start is before the end", () => {
    expect(inQuietHours(ist("2026-12-23T13:30:00"), "13:00", "14:00")).toBe(
      true,
    );
    expect(inQuietHours(ist("2026-12-23T14:00:00"), "13:00", "14:00")).toBe(
      false,
    );
  });
  it("means no quiet hours when start and end are the same", () => {
    expect(inQuietHours(ist("2026-12-23T03:00:00"), "00:00", "00:00")).toBe(
      false,
    );
  });
});

describe("toasts", () => {
  const me = "me";
  it("only for high and critical rows from others, never in quiet hours", () => {
    expect(shouldToast(row({ priority: "high" }), { me, quiet: false })).toBe(
      true,
    );
    expect(
      shouldToast(row({ priority: "critical" }), { me, quiet: false }),
    ).toBe(true);
    expect(shouldToast(row({ priority: "normal" }), { me, quiet: false })).toBe(
      false,
    );
    expect(shouldToast(row({ priority: null }), { me, quiet: false })).toBe(
      false,
    );
    expect(shouldToast(row({ priority: "high" }), { me, quiet: true })).toBe(
      false,
    );
    expect(
      shouldToast(row({ priority: "high", actor_id: me }), {
        me,
        quiet: false,
      }),
    ).toBe(false);
    expect(
      shouldToast(row({ priority: "high", read_at: "2026-12-23T10:00:00Z" }), {
        me,
        quiet: false,
      }),
    ).toBe(false);
  });
});

describe("snooze", () => {
  it("offers 1 hour, tomorrow 9:00 and next Monday 9:00 IST", () => {
    const now = ist("2026-12-23T22:30:00"); // a Wednesday
    const [hour, tomorrow, monday] = snoozeOptions(now);
    expect(hour.until.toISOString()).toBe(
      new Date(now.getTime() + 3_600_000).toISOString(),
    );
    expect(tomorrow.until.toISOString()).toBe(
      ist("2026-12-24T09:00:00").toISOString(),
    );
    expect(monday.until.toISOString()).toBe(
      ist("2026-12-28T09:00:00").toISOString(),
    );
  });
  it("on a Monday, next Monday is a week away", () => {
    const [, , monday] = snoozeOptions(ist("2026-12-28T08:00:00"));
    expect(monday.until.toISOString()).toBe(
      ist("2027-01-04T09:00:00").toISOString(),
    );
  });
  it("reads a custom time as IST and refuses the past and junk", () => {
    const now = ist("2026-12-23T10:00:00");
    expect(istLocalToDate("2026-12-24T10:30", now)?.toISOString()).toBe(
      ist("2026-12-24T10:30:00").toISOString(),
    );
    expect(istLocalToDate("2026-12-23T09:00", now)).toBeNull();
    expect(istLocalToDate("tomorrow", now)).toBeNull();
    expect(istLocalToDate("2026-13-01T10:00", now)).toBeNull();
  });
});

describe("links", () => {
  it("keeps paths on this site only", () => {
    expect(
      notificationHref({ link_path: "/kpis", link_query: "thread=a&msg=b" }),
    ).toBe("/kpis?thread=a&msg=b");
    expect(
      notificationHref({ link_path: "/kpis", link_query: "?person=x" }),
    ).toBe("/kpis?person=x");
    expect(
      notificationHref({ link_path: "https://evil.test/", link_query: null }),
    ).toBe("/");
    expect(
      notificationHref({ link_path: "//evil.test", link_query: null }),
    ).toBe("/");
    expect(
      notificationHref({ link_path: "/\\evil.test", link_query: null }),
    ).toBe("/");
    expect(notificationHref({ link_path: "/kpis", link_query: "a=1#x" })).toBe(
      "/kpis",
    );
  });
});

describe("web push helpers", () => {
  it("accepts only a 65-byte P-256 public key as base64url", () => {
    const key = `B${"A".repeat(86)}`;
    expect(isVapidPublicKey(key)).toBe(true);
    expect(base64UrlToBytes(key)).toHaveLength(65);
    expect(isVapidPublicKey(undefined)).toBe(false);
    expect(isVapidPublicKey("")).toBe(false);
    expect(isVapidPublicKey(`B${"A".repeat(85)}=`)).toBe(false);
  });
  it("names a device from its user agent", () => {
    expect(
      deviceName(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      ),
    ).toBe("Chrome on Windows");
    expect(
      deviceName(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit Safari/604.1",
      ),
    ).toBe("Safari on iOS");
    expect(deviceName(null)).toBe("A browser");
  });
});

describe("preference switches (as delivery.plan reads them)", () => {
  it("locks push off for kinds without push, and on for critical ones", () => {
    expect(channelsFor("task_approved", null).push).toMatchObject({
      on: false,
      locked: true,
    });
    expect(channelsFor("remark_escalation", null).push).toMatchObject({
      on: true,
      locked: true,
    });
    expect(channelsFor("remark_escalation", null).email).toMatchObject({
      on: true,
      locked: true,
    });
  });
  it("defaults email on for now and if-unread kinds, off for digest and none", () => {
    expect(channelsFor("remark_assigned", null).email.on).toBe(true);
    expect(channelsFor("remark_reply", null).email.on).toBe(false);
    expect(channelsFor("task_due_soon", null).email.on).toBe(false);
  });
  it("offers WhatsApp only on kinds that have it, off until chosen", () => {
    expect(channelsFor("alert_escalated", null).whatsapp).toMatchObject({
      on: false,
      locked: false,
    });
    expect(channelsFor("remark_reply", null).whatsapp).toMatchObject({
      on: false,
      locked: true,
    });
  });
  it("follows the saved row", () => {
    const pref = {
      kind: "remark_reply",
      push: false,
      email: true,
      whatsapp: null,
    };
    const ch = channelsFor("remark_reply", pref);
    expect(ch.push.on).toBe(false);
    expect(ch.email.on).toBe(true);
  });
});

describe("restoreRows (QA D3: a failed change puts the rows back)", () => {
  it("brings back a row that was taken out (done or snoozed) in its place, newest first", () => {
    const a = row({ id: "a", created_at: "2026-12-23T12:00:00Z" });
    const b = row({ id: "b", created_at: "2026-12-23T11:00:00Z" });
    const c = row({ id: "c", created_at: "2026-12-23T10:00:00Z" });
    expect(restoreRows([a, c], [b]).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("undoes a change that kept the row (seen, read, unread)", () => {
    const before = row({ id: "a", read_at: null, seen_at: null });
    const after = { ...before, read_at: "2026-12-23T12:00:00Z" };
    expect(restoreRows([after], [before])).toEqual([before]);
  });

  it("leaves rows it was not given as they are", () => {
    const a = row({ id: "a", seen_at: "2026-12-23T12:00:00Z" });
    expect(restoreRows([a], [])).toEqual([a]);
  });
});

describe("the dock the bell follows", () => {
  const kpi = {
    recordType: "kpi",
    recordId: "p1",
    pageKey: "performance",
    anchor: "kpi:EMP-01",
  };
  const page = {
    recordType: "page",
    recordId: null,
    pageKey: "tasks",
    anchor: null,
  };

  it("is the same for a new, equal dock (the first read after hydration)", () => {
    expect(dockSignature([])).toBe(dockSignature([]));
    expect(dockSignature([{ key: { ...kpi }, folded: true }])).toBe(
      dockSignature([{ key: { ...kpi }, folded: true }]),
    );
  });

  it("changes when Go to or Pin adds a chat, or a chat folds", () => {
    const one = dockSignature([{ key: kpi, folded: false }]);
    expect(one).not.toBe(dockSignature([]));
    expect(one).not.toBe(dockSignature([{ key: kpi, folded: true }]));
    expect(one).not.toBe(
      dockSignature([
        { key: kpi, folded: false },
        { key: page, folded: false },
      ]),
    );
    expect(dockSignature([{ key: page, folded: false }])).not.toBe(
      dockSignature([{ key: { ...page, pageKey: "brands" }, folded: false }]),
    );
  });
});

describe("for whom (P1-T17 on_behalf_of)", () => {
  const names = new Map([["p-asha", "Asha T."]]);
  it("names the person covered", () => {
    expect(onBehalfChip({ on_behalf_of: "p-asha" }, names)).toBe("For Asha T.");
  });
  it("never shows an id when the name is not known", () => {
    expect(onBehalfChip({ on_behalf_of: "p-other" }, names)).toBe(
      "For someone you cover",
    );
  });
  it("no chip for the person's own notifications", () => {
    expect(onBehalfChip({ on_behalf_of: null }, names)).toBeNull();
    expect(onBehalfChip({}, names)).toBeNull();
  });
});
