import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import type { NotificationRow } from "@/components/notifications/model";
import {
  NotificationsContext,
  type NotificationsContextValue,
} from "@/components/notifications/NotificationsProvider";
import { PopoverProvider } from "@/components/threads/PopoverProvider";
import { AlertLink, AlertPopover, AlertsProvider } from ".";
import { MyAlerts, useMyAlerts } from "./MyAlerts";
import {
  type AlertDetails,
  alertErrorMessage,
  alertTargets,
  eventText,
  nextStep,
  noTask,
  recordHref,
  recordNoun,
  snoozeChoices,
  standing,
  withheld,
} from "./model";
import { forgetAlert } from "./unsent";

const ID = "72a00000-0000-4000-8000-000000000001";
const TASK = "72d00000-0000-4000-8000-000000000001";
const JAI = "a0000000-0000-4000-8000-000000000010";

const NOTHING = {
  act: false,
  acknowledge: false,
  snooze: false,
  wake: false,
  note: false,
  resolve: false,
  hand_over: false,
  comment: false,
  make_task: false,
};
const ALL = {
  ...NOTHING,
  act: true,
  acknowledge: true,
  snooze: true,
  note: true,
  hand_over: true,
  comment: true,
  make_task: true,
};

function details(over: Partial<AlertDetails> = {}): AlertDetails {
  return {
    id: ID,
    version: "v1",
    rule_code: "task_overdue",
    rule: "Task overdue",
    severity: "high",
    state: "open",
    live: true,
    title: "Task overdue",
    detail: "It was due on Mon 21 Dec.",
    record_type: "task",
    record_id: TASK,
    brand_id: null,
    record_open: true,
    record_label: "KG-7201 · Festive reels",
    link_path: "/tasks/KG-7201",
    link_query: `alert=${ID}`,
    first_seen_at: "2026-12-21T04:30:00Z",
    last_seen_at: "2026-12-24T04:30:00Z",
    owner_id: JAI,
    owner: "Jai T.",
    mine: true,
    rule_owner: null,
    acknowledged_by: null,
    acknowledged_at: null,
    ack_note: null,
    snoozed_until: null,
    level: 0,
    resolved_at: null,
    resolved_by: null,
    resolution_note: null,
    clears_itself: true,
    snooze_until: new Date(Date.now() + 86_400_000).toISOString(),
    may: ALL,
    told: [
      {
        name: "Jai T.",
        at: "2026-12-21T04:30:00Z",
        escalated: false,
        covers: null,
      },
    ],
    ladder: [
      {
        level: 1,
        reached: false,
        at: "2099-12-24T04:30:00Z",
        to: ["team_lead"],
        people: ["Isha T."],
      },
    ],
    task: null,
    task_for: [{ id: JAI, name: "Jai T." }],
    no_task: false,
    events: [
      {
        id: "e1",
        kind: "raised",
        at: "2026-12-21T04:30:00Z",
        note: null,
        by: null,
      },
    ],
    others: [],
    ...over,
  };
}

const rpc = vi.fn();
const push = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/tasks",
  useSearchParams: () => search,
}));
vi.mock("@/lib/supabase/browser", () => ({
  createClient: () => ({
    rpc: (name: string, args: object) => rpc(name, args),
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  }),
}));
vi.mock("@/components/threads/realtime", () => ({
  teardownRealtime: async () => {},
  setRealtimePerson: vi.fn(),
  listenToThread: () => () => {},
  setTyping: vi.fn(),
}));
const loadThread = vi.fn();
const fetchBadges = vi.fn();
vi.mock("@/components/threads/data", () => ({
  fetchBadges: () => fetchBadges(),
  loadThread: (id: string) => loadThread(id),
  recordRef: async () => ({}),
  loadConversation: async () => ({
    threads: [],
    messages: [],
    participants: [],
    people: new Map(),
  }),
  loadRights: async () => new Map(),
  markRead: async () => {},
  loadDefaults: async () => null,
  ThreadsError: class extends Error {},
}));

let answers: Record<string, (args: Record<string, unknown>) => unknown>;
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  search = new URLSearchParams();
  push.mockReset();
  loadThread.mockReset().mockResolvedValue(null);
  fetchBadges.mockReset().mockResolvedValue(new Map());
  answers = { alert_window: () => details() };
  rpc
    .mockReset()
    .mockImplementation(async (name: string, args: Record<string, unknown>) => {
      const answer = answers[name]?.(args);
      return answer instanceof Error
        ? { data: null, error: { code: "42501", message: answer.message } }
        : { data: answer ?? null, error: null };
    });
});
afterEach(() => {
  cleanup();
  forgetAlert(ID);
  window.history.replaceState(null, "", "/");
});

const viewer = { personId: JAI, name: "Jai T.", role: "employee" as const };

function notifications(
  over: Partial<NotificationsContextValue> = {},
): NotificationsContextValue {
  return {
    rows: [],
    unseen: 0,
    names: new Map(),
    loaded: true,
    failed: false,
    quiet: null,
    version: 0,
    refresh: vi.fn(),
    patch: vi.fn(async () => true),
    markAll: async () => true,
    reportError: () => {},
    openUpdate: () => {},
    ...over,
  };
}

function show(children: React.ReactNode = null, value = notifications()) {
  const ui = () => (
    <PopoverProvider viewer={viewer}>
      <AlertsProvider>
        <NotificationsContext.Provider value={value}>
          <AlertLink alertId={ID} href={`/tasks/KG-7201?alert=${ID}`}>
            Task overdue, in a strip
          </AlertLink>
          {children}
          <AlertPopover />
        </NotificationsContext.Provider>
      </AlertsProvider>
    </PopoverProvider>
  );
  const view = render(ui());
  return { ...view, again: () => view.rerender(ui()) };
}

async function opened() {
  show();
  fireEvent.click(
    screen.getByRole("link", { name: "Task overdue, in a strip" }),
  );
  const window_ = await screen.findByRole("dialog", { name: "Task overdue" });
  return within(window_);
}
const calls = (name: string) =>
  rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args);

describe("the alert window", () => {
  it("opens over the page from a strip: what, since when, whose, who was told and who is next", async () => {
    const w = await opened();
    expect(push).not.toHaveBeenCalled();
    w.getByText("High");
    w.getByText("It was due on Mon 21 Dec.");
    w.getByText("KG-7201 · Festive reels");
    w.getByText("Jai T. (you)");
    w.getByText(/^Isha T\., on .*2099.*, if it is still open$/);
    w.getByText("Raised by the rule");
    w.getByText("It clears itself when the cause is fixed.");
    expect(w.queryByRole("button", { name: "Resolve" })).toBeNull();
    for (const name of [
      "Go to task",
      "I'm on it",
      "Snooze",
      "Hand over",
      "Create task",
      "Comment",
      "Close",
    ])
      w.getByRole("button", { name });
  });

  it("offers nothing to someone who only reads it, and says who can act", async () => {
    answers.alert_window = () =>
      details({ may: NOTHING, record_open: false, record_label: null });
    const w = await opened();
    expect(w.getAllByRole("button").map((b) => b.textContent?.trim())).toEqual([
      "Close",
    ]);
    w.getByText(/^You can read this alert\. Only the person it is with/);
    w.getByText("The task it is about is not shared with you");
  });

  it("gives an alert one may not read, or that is gone, the same plain message", async () => {
    answers.alert_window = () => null;
    show();
    fireEvent.click(screen.getByRole("link"));
    const w = within(
      await screen.findByRole("dialog", { name: "No access to this alert" }),
    );
    w.getByText("You can't open this alert");
  });

  it("says when it could not be loaded, and tries again", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "secret" } });
    show();
    fireEvent.click(screen.getByRole("link"));
    const w = within(await screen.findByRole("dialog", { name: "Alert" }));
    await w.findByText("This alert could not be loaded");
    expect(document.body.textContent).not.toContain("secret");
    fireEvent.click(w.getByRole("button", { name: /again/i }));
    await screen.findByRole("dialog", { name: "Task overdue" });
  });

  it("takes it: a note is asked for, and what was seen goes with it", async () => {
    answers.alert_window_act = () => ({
      done: true,
      alert: details({
        version: "v2",
        state: "acknowledged",
        acknowledged_by: "Jai T.",
        ack_note: "Two reels left",
      }),
    });
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "I'm on it" }));
    const field = w.getByLabelText("What are you doing about it?");
    expect(field).toHaveFocus();
    fireEvent.click(w.getByRole("button", { name: "I'm on it" }));
    expect(w.getByRole("alert")).toHaveTextContent(/few words/);
    expect(calls("alert_window_act")).toEqual([]);
    fireEvent.change(field, { target: { value: " Two reels left " } });
    fireEvent.click(w.getByRole("button", { name: "I'm on it" }));
    await w.findByText("You are on it.");
    expect(calls("alert_window_act")).toEqual([
      expect.objectContaining({
        p_alert_id: ID,
        p_seen: "v1",
        p_action: "acknowledge",
        p_note: "Two reels left",
      }),
    ]);
    w.getByText("Jai T. is on it: Two reels left");
    await waitFor(() =>
      expect(document.querySelector("[data-alert-message]")).toHaveFocus(),
    );
  });

  it("someone else acted meanwhile: nothing is done, the words stay, the next try is over the new state", async () => {
    let version = "v2";
    answers.alert_window_act = () => ({
      done: false,
      alert: details({
        version,
        state: "acknowledged",
        acknowledged_by: "Isha T.",
        ack_note: "Mine",
      }),
    });
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "Create task" }));
    fireEvent.keyDown(w.getByLabelText("Title"), { key: "Escape" });
    fireEvent.click(w.getByRole("button", { name: "I'm on it" }));
    const field = w.getByLabelText("What are you doing about it?");
    fireEvent.change(field, { target: { value: "I have it" } });
    fireEvent.click(w.getByRole("button", { name: "I'm on it" }));
    await w.findByText(/^Someone changed this alert while you had it open/);
    w.getByText("Isha T. is on it: Mine");
    expect(field).toHaveValue("I have it");
    version = "v3";
    fireEvent.click(w.getByRole("button", { name: "I'm on it" }));
    await waitFor(() =>
      expect(calls("alert_window_act").map((c) => c.p_seen)).toEqual([
        "v1",
        "v2",
      ]),
    );
  });

  it("a refresh behind an open form does not become what the person saw", async () => {
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "I'm on it" }));
    answers.alert_window = () => details({ version: "v9" });
    answers.alert_window_act = () => ({ done: false, alert: details() });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(calls("alert_window")).toHaveLength(2));
    fireEvent.change(w.getByLabelText("What are you doing about it?"), {
      target: { value: "x" },
    });
    fireEvent.click(w.getByRole("button", { name: "I'm on it" }));
    await waitFor(() =>
      expect(calls("alert_window_act")[0]?.p_seen).toBe("v1"),
    );
  });

  it("an alert that cleared itself says so and offers no action", async () => {
    answers.alert_window = () =>
      details({
        live: false,
        state: "auto_resolved",
        resolved_at: "2026-12-24T04:30:00Z",
        resolution_note: "Cleared: the task is done.",
        may: { ...NOTHING, comment: true },
      });
    const w = await opened();
    w.getByText(/^This alert cleared itself on .*\. The task is done\.$/);
    expect(w.queryByRole("button", { name: "I'm on it" })).toBeNull();
    expect(w.queryByText("Told next")).toBeNull();
    w.getByRole("button", { name: "Comment" });
  });

  it("shows the database's refusal in its own words, and no other database text", async () => {
    answers.alert_window_act = () =>
      new Error("High and critical alerts can be snoozed for up to 24 hours");
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "Snooze" }));
    fireEvent.click(w.getByRole("button", { name: /^In 1 hour/ }));
    expect(await w.findByRole("alert")).toHaveTextContent(
      "High and critical alerts can be snoozed for up to 24 hours.",
    );
  });

  it("offers only snooze times within the limit", async () => {
    answers.alert_window = () =>
      details({
        snooze_until: new Date(Date.now() + 2 * 3_600_000).toISOString(),
      });
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "Snooze" }));
    const form = within(document.querySelector("[data-alert-form]")!);
    expect(form.queryByRole("button", { name: /Monday/ })).toBeNull();
    form.getByRole("button", { name: /^As long as allowed/ });
    fireEvent.change(form.getByLabelText("Until another time (IST)"), {
      target: { value: "2099-01-01T10:00" },
    });
    fireEvent.click(form.getByRole("button", { name: "Snooze until then" }));
    expect(form.getByRole("alert")).toHaveTextContent(/^Pick a time up to/);
    expect(calls("alert_window_act")).toEqual([]);
  });

  it("hands it over to one of the people the database lists", async () => {
    answers.alert_handover_people = () => [
      { person_id: "p9", person_name: "Isha T.", role: "team_lead" },
    ];
    answers.alert_window_act = () => ({
      done: true,
      alert: details({ version: "v2", owner: "Isha T.", mine: false }),
    });
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "Hand over" }));
    await w.findByRole("option", { name: "Isha T., Team Lead" });
    fireEvent.change(w.getByLabelText("Who takes it over?"), {
      target: { value: "p9" },
    });
    fireEvent.click(w.getByRole("button", { name: "Hand it over" }));
    await w.findByText("It is with Isha T. now.");
    expect(calls("alert_window_act")[0]).toMatchObject({
      p_action: "hand_over",
      p_owner: "p9",
    });
  });

  it("makes a task filled in from the alert, and then leads to it", async () => {
    answers.alert_make_task = () => [{ task_id: "t", created: true }];
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "Create task" }));
    expect(w.getByLabelText("Title")).toHaveValue("Task overdue");
    expect(w.getByLabelText("Expected outcome")).toHaveValue(
      "It was due on Mon 21 Dec.",
    );
    answers.alert_window = () =>
      details({
        task: { id: "t", key: "KG-8000" },
        task_for: [],
        may: { ...ALL, make_task: false },
      });
    fireEvent.click(w.getByRole("button", { name: "Create task" }));
    await w.findByText("The task is made.");
    fireEvent.click(w.getByRole("button", { name: "KG-8000" }));
    expect(push).toHaveBeenCalledWith("/tasks/KG-8000");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("Escape closes the form first, then the window; the words are still there", async () => {
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "I'm on it" }));
    fireEvent.change(w.getByLabelText("What are you doing about it?"), {
      target: { value: "Half a sen" },
    });
    fireEvent.keyDown(w.getByLabelText("What are you doing about it?"), {
      key: "Escape",
    });
    const button = w.getByRole("button", { name: "I'm on it" });
    await waitFor(() => expect(button).toHaveFocus());
    fireEvent.click(button);
    expect(w.getByLabelText("What are you doing about it?")).toHaveValue(
      "Half a sen",
    );
    fireEvent.click(w.getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByRole("link")).toHaveFocus());
  });

  it("keeps what was typed for a task when the form or the window closes, and the browser asks before it is lost", async () => {
    const asks = () =>
      !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const w = await opened();
    expect(asks()).toBe(false);
    fireEvent.click(w.getByRole("button", { name: "Create task" }));
    fireEvent.change(w.getByLabelText("Title"), {
      target: { value: "Call the client" },
    });
    expect(asks()).toBe(true);
    fireEvent.keyDown(w.getByLabelText("Title"), { key: "Escape" });
    fireEvent.click(w.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("link"));
    const again = within(
      await screen.findByRole("dialog", { name: "Task overdue" }),
    );
    fireEvent.click(again.getByRole("button", { name: "Create task" }));
    expect(again.getByLabelText("Title")).toHaveValue("Call the client");
    // As it was filled in: nothing of mine left to lose.
    fireEvent.change(again.getByLabelText("Title"), {
      target: { value: "Task overdue" },
    });
    expect(asks()).toBe(false);
  });

  it("the task is made though the alert cannot be read again: it says so, and does not offer a second one", async () => {
    answers.alert_make_task = () => [{ task_id: "t", created: true }];
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "Create task" }));
    answers.alert_window = () => new Error("down");
    fireEvent.click(w.getByRole("button", { name: "Create task" }));
    await w.findByText(/^The task is made\. The alert could not be read again/);
    expect(w.queryByRole("button", { name: "Create task" })).toBeNull();
  });

  it("says why no task is offered, and for a remark where to make it", async () => {
    answers.alert_window = () =>
      details({
        record_type: "invoice",
        no_task: true,
        task_for: [],
        may: { ...ALL, make_task: false },
      });
    const w = await opened();
    w.getByText(/^No task is made from this alert, because more people read/);
    expect(w.queryByRole("button", { name: "Create task" })).toBeNull();
    expect(noTask({ no_task: true, record_type: "thread" })).toMatch(
      /open the remark/,
    );
    expect(noTask({ no_task: false, record_type: "thread" })).toBeNull();
  });

  it("a read that fails later says how old the alert is", async () => {
    const w = await opened();
    answers.alert_window = () => new Error("down");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await w.findByText(/^This alert could not be read again just now\./);
    w.getByText("It was due on Mon 21 Dec.");
    answers.alert_window = () => details();
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() =>
      expect(w.queryByText(/could not be read again/)).toBeNull(),
    );
  });

  it("each button's name holds the words on it, and the scrolling part can be reached by keyboard", async () => {
    fetchBadges.mockResolvedValue(
      new Map([
        [
          `alert|${ID}||`,
          { open: 2, unread: 1, overdue: false, escalation: false },
        ],
      ]),
    );
    const w = await opened();
    await w.findByRole("button", {
      name: "Comment (2): 2 open remarks, 1 unread, on this alert",
    });
    for (const button of w.getAllByRole("button")) {
      const name = button.getAttribute("aria-label");
      if (name) expect(name).toContain(button.textContent);
    }
    expect(w.getByRole("region", { name: "About this alert" })).toHaveAttribute(
      "tabindex",
      "0",
    );
  });

  it("Go to opens the exact page, without the alert in the address", async () => {
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "Go to task" }));
    expect(push).toHaveBeenCalledWith("/tasks/KG-7201");
  });

  it("an alert about a remark leads to the remark itself", async () => {
    answers.alert_window = () =>
      details({ record_type: "thread", record_id: "t1" });
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "Go to remark" }));
    await waitFor(() => expect(loadThread).toHaveBeenCalledWith("t1"));
  });

  it("comments are the alert's own thread, in the same window", async () => {
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "Comment" }));
    await screen.findByRole("dialog", { name: "Alert: Task overdue" });
    fireEvent.click(screen.getByRole("button", { name: "Back to the alert" }));
    await screen.findByRole("dialog", { name: "Task overdue" });
  });

  it("other alerts on the record open in its place", async () => {
    answers.alert_window = ({ p_alert_id }) =>
      p_alert_id === ID
        ? details({
            others: [{ id: "a2", title: "Task blocked", severity: "low" }],
          })
        : details({ id: "a2", title: "Task blocked" });
    const w = await opened();
    fireEvent.click(w.getByRole("button", { name: "Task blocked" }));
    await screen.findByRole("dialog", { name: "Task blocked" });
  });
});

describe("where alerts open from", () => {
  it("?alert= opens it on any page, and closing takes it out of the address", async () => {
    window.history.replaceState(null, "", `/tasks?view=team&alert=${ID}`);
    search = new URLSearchParams(window.location.search);
    show(<div data-remark-anchor={`task|${TASK}||`}>row</div>);
    await screen.findByRole("dialog", { name: "Task overdue" });
    await waitFor(() =>
      expect(screen.getByText("row")).toHaveAttribute("data-outlined"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.search).toBe("?view=team");
  });

  it("a link to an item of a brand leaves that item in view, not the strip at the top", async () => {
    const BRAND = "b0000000-0000-4000-8000-000000000001";
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this.textContent ?? "");
    };
    answers.alert_window = () =>
      details({
        record_type: "client_issue",
        brand_id: BRAND,
        link_path: `/brands/${BRAND}`,
        link_query: `issue=${TASK}&alert=${ID}`,
      });
    window.history.replaceState(null, "", `/?issue=${TASK}&alert=${ID}`);
    search = new URLSearchParams(window.location.search);
    show(
      <>
        <div data-remark-anchor={`alert|${ID}||`}>strip</div>
        <div data-remark-anchor={`brand|${BRAND}||client_issue:${TASK}`}>
          issue
        </div>
      </>,
    );
    await waitFor(() => expect(scrolled).toEqual(["issue"]));
    expect(screen.getByText("strip")).not.toHaveAttribute("data-outlined");
  });

  it("a badge opens the newest alert of its record", async () => {
    show(
      <AlertBadge
        label="KG-7201"
        count={{ recordId: TASK, open: 2, severity: "high", alertId: ID }}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "2 open alerts on KG-7201, highest high",
      }),
    );
    await screen.findByRole("dialog", { name: "Task overdue" });
    expect(push).not.toHaveBeenCalled();
  });

  it("the bell swaps to the alert, with a way back, and marks it read", async () => {
    const row = {
      id: "n1",
      kind: "alert_raised",
      reason: "owner",
      title: "Task overdue",
      body: null,
      link_path: "/tasks/KG-7201",
      link_query: `alert=${ID}`,
      record_type: "task",
      record_id: TASK,
      thread_id: null,
      alert_id: ID,
      actor_id: null,
      priority: "high",
      group_key: null,
      seen_at: null,
      read_at: null,
      done_at: null,
      snoozed_until: null,
      created_at: "2026-12-23T10:00:00Z",
    } satisfies NotificationRow;
    const value = notifications({ rows: [row], unseen: 1 });
    show(<NotificationBell />, value);
    fireEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    const list = within(
      await screen.findByRole("list", { name: "Latest notifications" }),
    );
    fireEvent.click(list.getAllByRole("button")[0]);
    await screen.findByText("It was due on Mon 21 Dec.");
    expect(value.patch).toHaveBeenCalledWith(["n1"], expect.anything());
    fireEvent.click(
      screen.getByRole("button", { name: "Back to notifications" }),
    );
    await screen.findByRole("list", { name: "Latest notifications" });
  });

  it("the Inbox lists mine and those escalated to me", async () => {
    answers.my_alerts = () => [
      {
        id: ID,
        severity: "high",
        state: "open",
        title: "Task overdue",
        detail: "",
        first_seen_at: "2026-12-23T10:00:00Z",
        snoozed_until: null,
        owner_id: "p2",
        owner_name: "Isha T.",
        why: "escalated",
      },
    ];
    function Tab() {
      return <MyAlerts alerts={useMyAlerts(0)} />;
    }
    show(<Tab />);
    const list = within(await screen.findByRole("list", { name: "My alerts" }));
    list.getByText("Escalated to you, with Isha T.");
    fireEvent.click(list.getByRole("button"));
    await screen.findByRole("dialog", { name: "Task overdue" });
  });
});

describe("words", () => {
  it("names any record type", () => {
    expect(
      ["client_issue", "opportunity", "ad_creative", "something_new"].map(
        recordNoun,
      ),
    ).toEqual(["client issue", "deal", "ad creative", "something new"]);
  });

  it("Go to keeps the page's own query, never the alert, and never leaves the site", () => {
    const at = (link_path: string, link_query: string | null) =>
      recordHref({ link_path, link_query });
    expect(at("/brands/x", `issue=1&alert=${ID}`)).toBe("/brands/x?issue=1");
    expect(at("/tasks/KG-1", `alert=${ID}`)).toBe("/tasks/KG-1");
    expect(at("//evil.example", null)).toBe("/");
    expect(alertTargets(details())).toEqual([
      `task|${TASK}||`,
      `alert|${ID}||`,
    ]);
    // The page of a deliverable (?line=) brings its own line into view.
    expect(
      alertTargets(
        details({
          record_type: "monthly_deliverable",
          brand_id: "b1",
          link_path: "/brands/b1",
          link_query: `line=x&alert=${ID}`,
        }),
      ),
    ).not.toContain(`alert|${ID}||`);
  });

  it("the next step: by name, at the next check when it is due, nobody at the top", () => {
    const now = new Date("2026-12-24T10:00:00Z");
    const step = {
      level: 1,
      reached: false,
      at: "2026-12-24T09:00:00Z",
      to: ["team_lead"],
      people: ["Isha T.", "Chitra T."],
    };
    expect(nextStep({ live: true, ladder: [step] }, now)).toBe(
      "Isha T. and Chitra T., at the next check, if it is still open",
    );
    expect(
      nextStep({ live: true, ladder: [{ ...step, people: [] }] }, now),
    ).toBe(
      "the team lead (nobody holds that post now), at the next check, if it is still open",
    );
    expect(
      nextStep({ live: true, ladder: [{ ...step, reached: true }] }, now),
    ).toBeNull();
    expect(nextStep({ live: false, ladder: [step] }, now)).toBeNull();
  });

  it("the history says who did what, and what the engine did", () => {
    const e = (kind: string, by: string | null) =>
      eventText({ id: "", kind, at: "", note: null, by });
    expect(e("acknowledged", "Jai T.")).toBe("Jai T. is on it");
    expect(e("snoozed", null)).toBe("The snooze was shortened");
    expect(e("reopened", null)).toBe("Open again");
    expect(e("task_made", "Isha T.")).toBe("Isha T. made a task");
    expect(e("something_else", null)).toBe("something else");
  });

  it("an escalated alert says who decides", () => {
    const may = { ...ALL, acknowledge: false, snooze: false };
    expect(withheld(details({ level: 1, may }))).toMatch(/^It was escalated/);
    expect(withheld(details({ level: 1 }))).toBeNull();
    expect(withheld(details({ snooze_until: null }))).toBe(
      "Its snooze time is used up.",
    );
    expect(standing(details())).toBeNull();
  });

  it("the last snooze choice is the limit itself", () => {
    const limit = "2026-12-24T11:30:00Z";
    expect(
      snoozeChoices(limit, new Date("2026-12-24T10:00:00Z")).map((c) => c.id),
    ).toEqual(["hour", "limit"]);
  });

  it("shows only messages written for people", () => {
    expect(
      alertErrorMessage({ code: "42501", message: "permission denied for x" }),
    ).toBe("You cannot do this with this alert.");
    expect(alertErrorMessage({ message: "relation y does not exist" })).toMatch(
      /^That did not work/,
    );
    expect(
      alertErrorMessage({
        code: "22023",
        message:
          "Lokesh T. cannot open this alert's record, so it cannot be handed to them",
      }),
    ).toBe(
      "Lokesh T. cannot open this alert's record, so it cannot be handed to them.",
    );
  });
});
