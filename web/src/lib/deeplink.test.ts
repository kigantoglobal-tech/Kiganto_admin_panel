import { describe, expect, it } from "vitest";
import {
  isUuid,
  parseDeepLink,
  withAlert,
  withTab,
  withThread,
  withoutOverlay,
} from "./deeplink";

const THREAD = "8f2c6a1e-3b4d-4c5e-9f60-7a8b9c0d1e2f";
const MESSAGE = "0b1c2d3e-4f50-4617-8899-aabbccddeeff";
const ALERT = "1a9e0f3c-5d7b-4e2a-8c6f-9b0a1d2e3f40";

describe("deep link builders", () => {
  it("adds a thread and keeps other params and the anchor", () => {
    expect(withThread("/brands/urban-threads?view=board#sow", THREAD)).toBe(
      `/brands/urban-threads?view=board&thread=${THREAD}#sow`,
    );
    expect(withThread("/tasks/KG-1091", THREAD, { messageId: MESSAGE })).toBe(
      `/tasks/KG-1091?thread=${THREAD}&msg=${MESSAGE}`,
    );
  });

  it("keeps one window: a thread replaces an alert and the other way round", () => {
    const withBoth = withThread(`/agency/ads?alert=${ALERT}&tab=meta`, THREAD);
    expect(withBoth).toBe(`/agency/ads?tab=meta&thread=${THREAD}`);
    expect(
      withAlert(`/agency/ads?thread=${THREAD}&msg=${MESSAGE}&q=x`, ALERT),
    ).toBe(`/agency/ads?q=x&alert=${ALERT}`);
  });

  it("sets and clears the tab", () => {
    expect(withTab("/brands/demo-foods", "billing")).toBe(
      "/brands/demo-foods?tab=billing",
    );
    expect(withTab("/brands/demo-foods?tab=billing&x=1", null)).toBe(
      "/brands/demo-foods?x=1",
    );
    expect(withTab("/people?tab=joiners", "policies")).toBe(
      "/people?tab=policies",
    );
  });

  it("removes the window params and nothing else", () => {
    expect(
      withoutOverlay(`/tasks?view=board&thread=${THREAD}&msg=${MESSAGE}#t`),
    ).toBe("/tasks?view=board#t");
    expect(withoutOverlay(`/agency/ads?alert=${ALERT}`)).toBe("/agency/ads");
  });

  it("works on absolute links for email and push", () => {
    expect(
      withThread("https://panel.example.test/kpis/person/42?x=1", THREAD),
    ).toBe(`https://panel.example.test/kpis/person/42?x=1&thread=${THREAD}`);
  });

  it("lower-cases ids", () => {
    expect(withAlert("/", ALERT.toUpperCase())).toBe(`/?alert=${ALERT}`);
  });

  it("rejects bad ids, tabs and hrefs", () => {
    expect(() => withThread("/tasks", "KG-1091")).toThrow(TypeError);
    expect(() => withThread("/tasks", `${THREAD}x`)).toThrow(TypeError);
    expect(() => withThread("/tasks", THREAD, { messageId: "1" })).toThrow(
      TypeError,
    );
    expect(() => withAlert("/tasks", "")).toThrow(TypeError);
    expect(() => withTab("/brands/x", "Billing")).toThrow(TypeError);
    expect(() => withTab("/brands/x", "a b")).toThrow(TypeError);
    for (const href of [
      "tasks",
      "//evil.test/x",
      "/\\evil.test",
      "javascript:alert(1)",
      "",
    ]) {
      expect(() => withThread(href, THREAD), href).toThrow(TypeError);
    }
  });
});

describe("parseDeepLink", () => {
  it("round-trips what the builders write", () => {
    const thread = withThread(
      withTab("/brands/urban-threads?view=list", "ads"),
      THREAD,
      {
        messageId: MESSAGE,
      },
    );
    expect(parseDeepLink(thread)).toEqual({
      overlay: { kind: "thread", id: THREAD, messageId: MESSAGE },
      tab: "ads",
    });

    const alert = withAlert(thread, ALERT);
    expect(parseDeepLink(alert)).toEqual({
      overlay: { kind: "alert", id: ALERT },
      tab: "ads",
    });

    expect(parseDeepLink(withoutOverlay(alert))).toEqual({
      overlay: null,
      tab: "ads",
    });
  });

  it("reads query strings, URLSearchParams and Next searchParams objects", () => {
    const expected = {
      overlay: { kind: "thread", id: THREAD, messageId: null },
      tab: null,
    };
    expect(parseDeepLink(`?thread=${THREAD}`)).toEqual(expected);
    expect(parseDeepLink(`thread=${THREAD}`)).toEqual(expected);
    expect(parseDeepLink(new URLSearchParams({ thread: THREAD }))).toEqual(
      expected,
    );
    expect(
      parseDeepLink({ thread: THREAD, other: ["a", "b"], none: undefined }),
    ).toEqual(expected);
    expect(
      parseDeepLink(`https://panel.example.test/x?thread=${THREAD}`),
    ).toEqual(expected);
  });

  it("returns nothing to open for a page without deep link params", () => {
    expect(parseDeepLink("/tasks?view=board")).toEqual({
      overlay: null,
      tab: null,
    });
    expect(parseDeepLink({})).toEqual({ overlay: null, tab: null });
  });

  it("never throws: a malformed href opens nothing", () => {
    for (const bad of [
      "//[",
      "https://",
      "http://[::1",
      `//exa mple.com/?thread=${THREAD}`,
      `http://exa mple.com/?thread=${THREAD}`,
    ]) {
      expect(parseDeepLink(bad), bad).toEqual({ overlay: null, tab: null });
    }
  });

  it("rejects ids that are not UUIDs", () => {
    for (const bad of [
      "",
      "KG-1091",
      "8f2c",
      `${THREAD}0`,
      `{${THREAD}}`,
      THREAD.replace(/-/g, ""),
      `${THREAD.slice(0, -1)}g`,
      "' or 1=1 --",
      "<script>alert(1)</script>",
    ]) {
      expect(parseDeepLink({ thread: bad }).overlay, bad).toBeNull();
      expect(parseDeepLink({ alert: bad }).overlay, bad).toBeNull();
    }
  });

  it("rejects repeated params", () => {
    expect(
      parseDeepLink(`?thread=${THREAD}&thread=${THREAD}`).overlay,
    ).toBeNull();
    expect(parseDeepLink(`?alert=${ALERT}&alert=${ALERT}`).overlay).toBeNull();
    expect(parseDeepLink(`?tab=ads&tab=billing`).tab).toBeNull();
  });

  it("opens the alert when a link names its remark too (remark_overdue)", () => {
    expect(parseDeepLink(`?thread=${THREAD}&alert=${ALERT}`).overlay).toEqual({
      kind: "alert",
      id: ALERT,
    });
    expect(parseDeepLink(`?thread=${THREAD}&alert=junk`).overlay?.kind).toBe(
      "thread",
    );
  });

  it("keeps the thread when only the message id is bad", () => {
    expect(parseDeepLink(`?thread=${THREAD}&msg=nope`).overlay).toEqual({
      kind: "thread",
      id: THREAD,
      messageId: null,
    });
  });

  it("ignores a message id without a thread", () => {
    expect(parseDeepLink(`?msg=${MESSAGE}`).overlay).toBeNull();
  });

  it("lower-cases ids it reads", () => {
    expect(parseDeepLink(`?alert=${ALERT.toUpperCase()}`).overlay).toEqual({
      kind: "alert",
      id: ALERT,
    });
  });

  it("accepts only slug tabs, and only the page's tabs when it lists them", () => {
    const tabs = ["overview", "work", "billing", "history"] as const;
    expect(parseDeepLink("?tab=billing", { tabs }).tab).toBe("billing");
    expect(parseDeepLink("?tab=payroll", { tabs }).tab).toBeNull();
    expect(parseDeepLink("?tab=payroll").tab).toBe("payroll");
    for (const bad of [
      "",
      "Billing",
      "1st",
      "a b",
      "../x",
      "x".repeat(41),
      "%3Cb%3E",
    ]) {
      expect(parseDeepLink({ tab: bad }).tab, bad).toBeNull();
    }
  });
});

describe("isUuid", () => {
  it("accepts canonical UUIDs in any case only", () => {
    expect(isUuid(THREAD)).toBe(true);
    expect(isUuid(THREAD.toUpperCase())).toBe(true);
    expect(isUuid(null)).toBe(false);
    expect(isUuid(42)).toBe(false);
    expect(isUuid(` ${THREAD}`)).toBe(false);
  });
});
