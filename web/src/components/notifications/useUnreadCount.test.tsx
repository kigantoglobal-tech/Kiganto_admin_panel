import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import type { NotificationRow } from "./model";
import {
  NotificationsContext,
  type NotificationsContextValue,
  useUnreadCount,
} from "./NotificationsProvider";

function row(id: string, read: boolean): NotificationRow {
  return {
    id,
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
    seen_at: read ? "2026-12-23T10:01:00Z" : null,
    read_at: read ? "2026-12-23T10:01:00Z" : null,
    done_at: null,
    snoozed_until: null,
    created_at: "2026-12-23T10:00:00Z",
  };
}

function value(
  over: Partial<NotificationsContextValue>,
): NotificationsContextValue {
  return {
    rows: [],
    unseen: 0,
    names: new Map(),
    loaded: true,
    failed: false,
    quiet: null,
    version: 0,
    refresh: () => {},
    patch: async () => true,
    markAll: async () => true,
    reportError: () => {},
    openUpdate: () => {},
    ...over,
  };
}

function countWith(v: NotificationsContextValue | null) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NotificationsContext.Provider value={v}>
      {children}
    </NotificationsContext.Provider>
  );
  return renderHook(() => useUnreadCount(), { wrapper }).result.current;
}

describe("useUnreadCount (for P1-T19)", () => {
  it("counts the rows not read yet", () => {
    const rows = [row("a", false), row("b", true), row("c", false)];
    expect(countWith(value({ rows }))).toBe(2);
  });

  it("is 0 only when everything is read", () => {
    expect(countWith(value({ rows: [row("a", true)] }))).toBe(0);
    expect(countWith(value({ rows: [] }))).toBe(0);
  });

  it("is null while loading, after a failed first load, and outside the shell (never 0, G-10)", () => {
    const rows = [row("a", false)];
    expect(countWith(value({ rows, loaded: false }))).toBeNull();
    expect(
      countWith(value({ rows: [], loaded: false, failed: true })),
    ).toBeNull();
    expect(countWith(null)).toBeNull();
  });
});
