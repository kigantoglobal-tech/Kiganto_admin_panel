import { describe, expect, it } from "vitest";
import {
  brandErrorMessage,
  brandTabs,
  deliveryText,
  isHealthStale,
  isHttpsAddress,
  pickTab,
  safeHref,
} from "./brand";
import { buildHistory, HISTORY_KINDS, type HistoryRows } from "./history";

const ids = (kind: string, all?: boolean) =>
  brandTabs(kind, all).map((t) => t.id);

describe("the brand's tabs", () => {
  it("shows the built ones, in docs/09 order", () => {
    expect(ids("client")).toEqual([
      "overview",
      "work",
      "content",
      "ads",
      "seo",
      "influencers",
      "studio",
      "competitors",
      "budget",
      "reports",
      "billing",
      "links",
      "history",
    ]);
  });

  it("never has a Billing or Reports tab for an internal brand, even once it is built (Q-14)", () => {
    expect(ids("client", true)).toContain("billing");
    expect(ids("internal", true)).not.toContain("billing");
    expect(ids("internal", true)).not.toContain("reports");
    expect(ids("internal", true)).toHaveLength(ids("client", true).length - 2);
  });

  it("opens the asked tab, Work for a link with dates, else Overview", () => {
    expect(pickTab("client", "history", false)).toBe("history");
    expect(pickTab("client", undefined, true)).toBe("work");
    expect(pickTab("client", "links", true)).toBe("links");
    expect(pickTab("client", undefined, false)).toBe("overview");
    expect(pickTab("client", "nope", false)).toBe("overview");
    expect(pickTab("internal", "billing", false)).toBe("overview");
    expect(pickTab("client", "billing", false)).toBe("billing");
    // Billing is left out for a role that does not read it (docs/04), by link too.
    expect(pickTab("client", "billing", false, ["billing"])).toBe("overview");
    expect(
      brandTabs("client", false, ["billing"]).map((t) => t.id),
    ).not.toContain("billing");
  });
});

describe("a stale health call", () => {
  const now = new Date("2026-03-10T10:00:00Z");
  it("is one over 8 days old, or none", () => {
    expect(isHealthStale("2026-03-02T10:00:00Z", now)).toBe(false);
    expect(isHealthStale("2026-03-02T09:59:59Z", now)).toBe(true);
    expect(isHealthStale(null, now)).toBe(true);
  });
});

describe("addresses", () => {
  it.each([
    ["https://drive.example/a?b=1#c", true],
    ["http://drive.example", false],
    ["javascript:alert(1)", false],
    ["https://user:secret@drive.example", false],
    ["https://a b.example", false],
    ["https://", false],
  ])("%s may be saved: %s", (url, ok) => {
    expect(isHttpsAddress(url)).toBe(ok);
  });

  it("only links to web addresses", () => {
    expect(safeHref("http://old.example/")).toBe("http://old.example/");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("data:text/html,x")).toBeNull();
    expect(safeHref("old.example")).toBeNull();
    expect(safeHref(null)).toBeNull();
  });
});

describe("a refused write", () => {
  it("is explained in our own words, never the database's text", () => {
    const text = (code: string, message: string) =>
      brandErrorMessage({ code, message });
    expect(text("42501", "row-level security for table x")).toBe(
      "You cannot make this change on this brand.",
    );
    // P3-T09: consent to WhatsApp belongs to a number.
    expect(
      text(
        "22023",
        "The agreement to WhatsApp messages was for the old number",
      ),
    ).toContain("once they agree for the new number");
    expect(
      text("22023", "This number said STOP on WhatsApp after that consent"),
    ).toContain("Ask them again");
    expect(
      text("23514", 'violates check constraint "brand_links_https_only"'),
    ).toContain("https address");
    expect(
      text(
        "23514",
        'violates check constraint "brand_members_ends_after_start"',
      ),
    ).toContain("before the day they started");
    expect(
      text(
        "23505",
        'duplicate key "brand_members_brand_id_person_id_department_id_idx"',
      ),
    ).toContain("already on the brand");
    expect(text("22023", "There is already a brand with this name")).toContain(
      "already a brand with this name",
    );
    expect(text("22023", "Choose another day-to-day contact first")).toContain(
      "needs a day-to-day contact",
    );
    expect(text("22023", "A last day that has passed can only be")).toContain(
      "add them again",
    );
    expect(text("XX000", "secret internals")).toBe(
      "This could not be saved. Try again in a moment.",
    );
  });
});

describe("the history", () => {
  const p = (name: string) => ({ full_name: name, display_name: null });
  const change = (
    what: string,
    old_value: string | null,
    new_value: string | null,
    rest: Partial<HistoryRows["changes"][number]>,
  ) => ({
    at: "",
    what,
    who: "Asha",
    old_value,
    new_value,
    detail: null,
    record_id: null,
    still_archived: false,
    ...rest,
  });
  const rows: HistoryRows = {
    threads: [
      {
        id: "t1",
        type: "question",
        record_type: "brand",
        record_label: "Demo Foods",
        created_at: "2026-03-01T05:00:00Z",
        resolved_at: "2026-03-09T05:00:00Z",
        creator: p("Jai"),
        resolver: p("Isha"),
      },
    ],
    decisions: [
      {
        id: "d1",
        title: "Pause ads",
        status: "decided",
        decision: "Pause for a week",
        created_at: "2026-03-02T05:00:00Z",
        decided_at: "2026-03-03T05:00:00Z",
        creator: p("Isha"),
        decider: p("Asha"),
      },
    ],
    stages: [
      {
        id: "s1",
        from_stage: "proposal",
        to_stage: "sow",
        changed_at: "2026-02-01T05:00:00Z",
        note: null,
        changer: p("Esha"),
        opportunity: { code: "OPP-1" },
      },
    ],
    sows: [
      {
        id: "w1",
        version: 2,
        status: "signed",
        created_at: "2026-02-02T05:00:00Z",
        sent_on: "2026-02-03",
        signed_on: "2026-02-04",
        writer: null,
      },
    ],
    members: [
      {
        id: "m1",
        role_on_brand: "executor",
        from_date: "2026-02-05",
        to_date: "2026-03-31",
        person: p("Jai"),
      },
      {
        id: "m2",
        role_on_brand: "observer",
        from_date: "2026-01-05",
        to_date: "2026-02-28",
        person: null,
      },
    ],
    alerts: [
      {
        id: "a1",
        title: "Brand turned red: Demo Foods",
        detail: "Red since 4 Mar.",
        severity: "high",
        first_seen_at: "2026-03-04T05:00:00Z",
        resolved_at: "2026-03-05T05:00:00Z",
        resolution_note: "Cleared: the brand is green.",
        resolver: null,
      },
    ],
    changes: [
      change("contact_archived", null, "Ravi", {
        at: "2026-01-04T05:00:00Z",
        record_id: "c1",
        still_archived: true,
      }),
      change("link_restored", "drive_folder", null, {
        at: "2026-01-03T05:00:00Z",
        record_id: "l1",
        detail: "https://drive.example/x",
      }),
      change("account_manager", "Harish", "Isha", {
        at: "2026-01-02T05:00:00Z",
      }),
      change("health", null, "red", {
        at: "2026-01-01T05:00:00Z",
        detail: "Late payments",
      }),
      change("something_new", null, null, { at: "2026-01-01T05:00:00Z" }),
      change("status", "onboarding", "churned", {
        at: "2025-12-31T05:00:00Z",
      }),
    ],
  };
  const events = buildHistory(rows, "demo-foods", "2026-03-10");

  it("has every kind of event", () => {
    expect(new Set(events.map((e) => e.kind))).toEqual(new Set(HISTORY_KINDS));
  });

  it("is newest first, and leaves out an end still to come", () => {
    expect(events.map((e) => e.id)).toEqual([
      "thread-resolved:t1",
      "alert-closed:a1",
      "alert:a1",
      "decision-made:d1",
      "decision:d1",
      "thread:t1",
      "member-end:m2",
      "member:m1",
      "sow-signed:w1",
      "sow-sent:w1",
      "sow:w1",
      "stage:s1",
      "member:m2",
      "change:2026-01-04T05:00:00Z:0",
      "change:2026-01-03T05:00:00Z:1",
      "change:2026-01-02T05:00:00Z:2",
      "change:2026-01-01T05:00:00Z:3",
      "change:2025-12-31T05:00:00Z:5",
    ]);
  });

  it("says what changed on the brand, and what can be brought back", () => {
    const last = events.slice(-5);
    expect(last.map((e) => e.text)).toEqual([
      "Contact archived: Ravi",
      "Link brought back: Drive folder",
      "Account Manager changed from Harish to Isha",
      "Health changed from not set to red",
      "Status changed from onboarding to churned",
    ]);
    expect(last[3]).toMatchObject({ who: "Asha", detail: "Late payments" });
    expect(last[0].archived).toEqual({
      kind: "contact",
      id: "c1",
      name: "Ravi",
    });
    expect(last[1].archived).toBeUndefined();
  });

  it("links remarks and alerts to their window on this brand, and names who it can", () => {
    const by = new Map(events.map((e) => [e.id, e]));
    expect(by.get("thread:t1")?.href).toBe(
      "/brands/demo-foods?tab=history&thread=t1",
    );
    expect(by.get("alert:a1")?.href).toBe(
      "/brands/demo-foods?tab=history&alert=a1",
    );
    expect(by.get("member:m2")?.text).toContain("Someone you cannot see");
    expect(by.get("decision-made:d1")?.detail).toBe("Pause for a week");
  });
});

describe("this month's delivery on /brands", () => {
  const lines = { behind: 0, open: 1, done: 2, not_counted: 0 };
  it("counts lines, and says what is behind or not counted yet", () => {
    expect(deliveryText(lines, "client")).toEqual({
      text: "This month: 2 of 3 done",
      behind: false,
    });
    expect(
      deliveryText({ ...lines, behind: 1, not_counted: 2 }, "client"),
    ).toEqual({
      text: "This month: 2 of 6 done, 1 behind, 2 not counted yet",
      behind: true,
    });
  });
  it("tells none, not loaded and hidden apart (G-10)", () => {
    expect(deliveryText("none", "client")?.text).toBe(
      "No deliverables this month",
    );
    expect(deliveryText("none", "internal")).toBeNull();
    expect(deliveryText(null, "client")?.text).toMatch(/could not be loaded/);
    expect(deliveryText("hidden", "client")).toBeNull();
  });
});
