import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeRest, type Row } from "@/lib/supabase/testing";
import { Conversation } from "./Conversation";

// P5-T01 M-1: a chat of any length opens at its newest message, and "Show older messages" reads back without moving
// what is on the screen. The loaders are the real ones; only the REST API is a stand-in.

const ME = "a0000000-0000-4000-8000-000000000002";
const OTHER = "a0000000-0000-4000-8000-000000000003";
const threads = {
  viewer: { personId: ME, name: "Bharat T.", role: "business_head" },
  pin: () => true,
  goTo: () => {},
  bump: () => {},
};
const refresh = vi.fn();
const badges = { refresh };
vi.mock("./PopoverProvider", () => ({ useThreads: () => threads }));
vi.mock("./BadgeProvider", () => ({ useBadges: () => badges }));
let live = new Map<string, () => void>();
vi.mock("./realtime", () => ({
  listenToThread: (id: string, on: { onChange: () => void }) => {
    live.set(id, on.onChange);
    return () => live.delete(id);
  },
  setTyping: vi.fn(),
}));
vi.mock("./attachment-action", () => ({ signAttachment: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/brands",
  useSearchParams: () => new URLSearchParams(),
}));

let messages: Row[];
let rest: ReturnType<typeof fakeRest>;
const rpc = vi.fn(async (name: string) => ({
  data: name === "thread_rights" ? [{ can_reply: true }] : null,
  error: null,
}));
vi.mock("@/lib/supabase/browser", () => ({
  createClient: () => ({
    from: (table: string) => rest.from(table),
    rpc: (name: string, args: unknown) =>
      (rpc as unknown as (n: string, a: unknown) => unknown)(name, args),
  }),
}));

const at = (minute: number) =>
  new Date(Date.UTC(2026, 0, 1) + minute * 60_000).toISOString();
const message = (thread: number, n: number, over: Row = {}): Row => ({
  id: `m${thread}-${String(n).padStart(4, "0")}`,
  thread_id: `t${thread}`,
  author_id: OTHER,
  body: `Remark ${thread} line ${n}`,
  mentions: null,
  attachments: null,
  kind: "message",
  created_at: at(thread * 1000 + n),
  removed_at: null,
  ...over,
});

/** `count` remarks with `lines` messages each. */
function serve(count: number, lines: number) {
  const list: Row[] = [];
  messages = [];
  for (let t = 0; t < count; t += 1) {
    list.push({
      id: `t${t}`,
      record_type: "brand",
      record_id: "b4",
      page_key: "brands",
      anchor: null,
      record_label: "Mock Motors",
      type: "note",
      status: "open",
      assignee_id: null,
      due_at: null,
      created_at: at(t * 1000),
      last_message_at: at(t * 1000 + lines - 1),
    });
    for (let n = 0; n < lines; n += 1) messages.push(message(t, n));
  }
  rest = fakeRest({
    threads: list,
    thread_messages: messages,
    message_reactions: [],
    thread_participants: list.map((t) => ({
      thread_id: t.id,
      person_id: OTHER,
      role: "raiser",
    })),
    people: [
      { id: ME, display_name: "Bharat T.", full_name: "", role: "hr" },
      { id: OTHER, display_name: "Chitra T.", full_name: "", role: "hr" },
    ],
  });
}

const chat = {
  key: {
    recordType: "brand",
    recordId: "b4",
    pageKey: null,
    anchor: null,
  },
  meta: {
    label: "Mock Motors",
    place: "Brand",
    goToHref: "/brands/mock-motors",
    goToLabel: "Go to brand",
    pageKey: "brands",
  },
};

// Hundreds of messages are drawn: on a busy machine that takes longer than the usual five seconds.
vi.setConfig({ testTimeout: 30_000 });

const FAILED = "The older messages could not be loaded. Try again.";
const LINE = 40;
// By selector and text: a role query over hundreds of messages takes seconds in jsdom.
const log = () => document.querySelector<HTMLElement>('[role="log"]')!;
const bubbles = () => [
  ...document.querySelectorAll<HTMLElement>("[data-message-id]"),
];
const older = () =>
  screen.queryByText("Show older messages", { selector: "button" });
const showOlder = async () => {
  const before = bubbles().length;
  fireEvent.click(older()!);
  await waitFor(() => expect(bubbles().length).toBeGreaterThan(before), {
    timeout: 10_000,
  });
};
/** As the browser does: the place, and the event that tells of it. */
const scrollTo = (top: number) => {
  log().scrollTop = top;
  fireEvent.scroll(log());
};
const newMessages = () =>
  screen.queryByText("New messages", { selector: "button" });
/** Something was said in this remark: its channel tells, and the chat reads again. */
const hint = async (thread: string) => {
  act(() => live.get(thread)!());
  await act(() => new Promise((done) => setTimeout(done, 250)));
};

beforeEach(() => {
  live = new Map();
  rpc.mockClear();
  refresh.mockClear();
  // Every message is 40 px high, and the window shows ten of them.
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.querySelectorAll("[data-message-id]").length * LINE;
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(
    function (this: HTMLElement) {
      return bubbles().indexOf(this) * LINE;
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a chat with more messages than one read gives", () => {
  it("opens at the newest one and says that there are older ones", async () => {
    serve(1, 1450);
    render(<Conversation chat={chat} variant="window" />);
    expect(await screen.findByText("Remark 0 line 1449")).toBeInTheDocument();
    expect(log().scrollTop).toBe(log().scrollHeight);
    expect(older()).toBeInTheDocument();
  });

  it("a short one has no such button", async () => {
    serve(2, 5);
    render(<Conversation chat={chat} variant="window" />);
    await screen.findByText("Remark 1 line 4");
    expect(older()).toBeNull();
  });

  it("older messages come in above, and the line being read stays where it is", async () => {
    serve(1, 450);
    render(<Conversation chat={chat} variant="window" />);
    await screen.findByText("Remark 0 line 449");
    expect(bubbles()).toHaveLength(200);
    log().scrollTop = 0;
    await showOlder();
    expect(bubbles()).toHaveLength(400);
    // The first line of before is still the first one in view.
    expect(bubbles()[log().scrollTop / LINE].dataset.messageId).toBe("m0-0250");
    await showOlder();
    expect(bubbles()).toHaveLength(450);
    expect(bubbles()[0].dataset.messageId).toBe("m0-0000");
    // Nothing is older now: the button is gone and the keyboard stays in the chat.
    expect(older()).toBeNull();
    expect(log()).toHaveFocus();
  });

  it("a new message keeps the older ones, counts as one new, and does not pull the reader away", async () => {
    serve(1, 450);
    const onNew = vi.fn();
    render(<Conversation chat={chat} variant="dock" onNewMessage={onNew} />);
    await screen.findByText("Remark 0 line 449");
    scrollTo(0);
    await showOlder();
    const place = log().scrollTop;
    messages.push(message(0, 450));
    await hint("t0");
    expect(bubbles()).toHaveLength(401);
    expect(log().scrollTop).toBe(place);
    expect(onNew.mock.calls).toEqual([[1]]);
    // Someone at the end follows it.
    scrollTo(log().scrollHeight - 400);
    messages.push(message(0, 451));
    await hint("t0");
    expect(log().scrollTop).toBe(log().scrollHeight);
    expect(onNew.mock.calls).toEqual([[1], [1]]);
  });

  it("nobody who scrolled up is moved: a button says that something came (R-2)", async () => {
    serve(1, 150);
    render(<Conversation chat={chat} variant="window" />);
    await screen.findByText("Remark 0 line 149");
    scrollTo(1000);
    messages.push(message(0, 150));
    await hint("t0");
    expect(log().scrollTop).toBe(1000);
    // Not inside the messages, which are read out.
    expect(log()).not.toContainElement(newMessages());
    fireEvent.click(newMessages()!);
    expect(log().scrollTop).toBe(log().scrollHeight);
    expect(newMessages()).toBeNull();
    expect(log()).toHaveFocus();
    // At the end again: the next one is followed.
    messages.push(message(0, 151));
    await hint("t0");
    expect(log().scrollTop).toBe(log().scrollHeight);
    expect(newMessages()).toBeNull();
  });

  it("scrolling down to it does the same as the button (R-2)", async () => {
    serve(1, 150);
    render(<Conversation chat={chat} variant="window" />);
    await screen.findByText("Remark 0 line 149");
    scrollTo(1000);
    messages.push(message(0, 150));
    await hint("t0");
    expect(newMessages()).not.toBeNull();
    scrollTo(151 * LINE - 400);
    expect(newMessages()).toBeNull();
  });

  it("reading again without anything new shows no button (R-2)", async () => {
    serve(1, 150);
    render(<Conversation chat={chat} variant="window" />);
    await screen.findByText("Remark 0 line 149");
    scrollTo(1000);
    await hint("t0");
    expect(log().scrollTop).toBe(1000);
    expect(newMessages()).toBeNull();
  });

  it("their own message brings them to the end (R-2)", async () => {
    serve(1, 150);
    render(<Conversation chat={chat} variant="window" />);
    await screen.findByText("Remark 0 line 149");
    await waitFor(() =>
      expect(document.querySelector("textarea")).toBeEnabled(),
    );
    scrollTo(1000);
    const box = document.querySelector("textarea")!;
    fireEvent.change(box, { target: { value: "My answer" } });
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }));
    expect(screen.getByText("My answer")).toBeInTheDocument();
    expect(log().scrollTop).toBe(log().scrollHeight);
  });

  it("says when the older ones cannot be read, and tries again", async () => {
    serve(1, 450);
    render(<Conversation chat={chat} variant="window" />);
    await screen.findByText("Remark 0 line 449");
    const whole = rest;
    rest = {
      ...whole,
      from: () => {
        throw new Error("offline");
      },
    };
    fireEvent.click(older()!);
    await screen.findByText(FAILED, { selector: '[role="alert"]' });
    expect(bubbles()).toHaveLength(200);
    rest = whole;
    await showOlder();
    expect(screen.queryByText(FAILED)).toBeNull();
  });
});

describe("a chat with more than 100 remarks", () => {
  it("shows the newest, is live on it, and marks every remark read", async () => {
    serve(101, 3);
    render(<Conversation chat={chat} variant="window" />);
    expect(await screen.findByText("Remark 100 line 2")).toBeInTheDocument();
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(live.has("t100")).toBe(true);
    expect(live.size).toBe(10);
    const read = (
      rpc.mock.calls as unknown as [string, { p_thread_ids: string[] }][]
    ).filter(([name]) => name === "mark_threads_read");
    expect(read[0][1].p_thread_ids).toHaveLength(101);
    // The rights are asked for the ten that are live, not for each of the 101.
    expect(
      rpc.mock.calls.filter(([name]) => name === "thread_rights"),
    ).toHaveLength(10);
  });

  it("a link to an old message opens the chat on it, and the remark can be answered", async () => {
    serve(150, 3);
    render(
      <Conversation
        chat={chat}
        variant="window"
        focusThreadId="t20"
        messageId="m20-0001"
      />,
    );
    await screen.findByText("Remark 20 line 1");
    // A third of the window above it.
    const place = bubbles().findIndex(
      (b) => b.dataset.messageId === "m20-0001",
    );
    expect(log().scrollTop).toBe(place * LINE - 400 / 3);
    expect(screen.getByText("Remark 149 line 2")).toBeInTheDocument();
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("thread_rights", { p_thread_id: "t20" }),
    );
    await waitFor(() =>
      expect(document.querySelector("textarea")).toBeEnabled(),
    );
  });
});

describe("unread messages further up (R-1)", () => {
  const open = async (upTo: number) => {
    serve(1, 450);
    // Read up to message `upTo`; 200 are loaded, from message 250 on.
    rest.tables.thread_participants.push({
      thread_id: "t0",
      person_id: ME,
      role: "assignee",
      last_read_at: at(upTo),
    });
    render(<Conversation chat={chat} variant="window" />);
    await screen.findByText("Remark 0 line 449");
  };
  const further = () =>
    screen.queryByText(/unread messages? further up$/, { selector: "button" });

  it("the chat says how many, outside of what scrolls, and goes to the first", async () => {
    await open(237);
    expect(further()).toHaveTextContent("12 unread messages further up");
    expect(log()).not.toContainElement(further());
    // Marked as read all the same (docs/03 section 2).
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("mark_threads_read", {
        p_thread_ids: ["t0"],
      }),
    );
    // It stays when the chat is read again.
    await hint("t0");
    expect(further()).not.toBeNull();
    fireEvent.click(further()!);
    await screen.findByText("Remark 0 line 238");
    expect(bubbles()[0].dataset.messageId).toBe("m0-0238");
    expect(log().scrollTop).toBe(0 - 400 / 3);
    expect(further()).toBeNull();
    expect(log()).toHaveFocus();
  });

  it("one is a message, and reaching it with Show older messages is enough", async () => {
    await open(248);
    expect(further()).toHaveTextContent("1 unread message further up");
    await showOlder();
    expect(further()).toBeNull();
  });

  it("says nothing when the unread ones are on the screen", async () => {
    await open(300);
    expect(further()).toBeNull();
  });

  it("the dock does not count them as new", async () => {
    serve(1, 450);
    const onNew = vi.fn();
    rest.tables.thread_participants.push({
      thread_id: "t0",
      person_id: ME,
      role: "assignee",
      last_read_at: at(237),
    });
    render(<Conversation chat={chat} variant="dock" onNewMessage={onNew} />);
    await screen.findByText("Remark 0 line 449");
    fireEvent.click(further()!);
    await screen.findByText("Remark 0 line 238");
    await hint("t0");
    expect(onNew).not.toHaveBeenCalled();
  });

  it("the first one out of reach: says so, and the reader stays", async () => {
    serve(1, 5400);
    rest.tables.thread_participants.push({
      thread_id: "t0",
      person_id: ME,
      role: "assignee",
      last_read_at: at(50),
    });
    render(<Conversation chat={chat} variant="window" />);
    await screen.findByText("Remark 0 line 5399");
    expect(further()).toHaveTextContent(
      "Over 4,900 unread messages further up",
    );
    const place = log().scrollTop;
    fireEvent.click(further()!);
    // The oldest that was counted is 5,200 from the end.
    await screen.findByText(/^The first unread message is too far back/);
    expect(bubbles()).toHaveLength(200);
    expect(log().scrollTop).toBe(place);
  });
});

describe("links", () => {
  const at_ = (id: string) =>
    bubbles().findIndex((b) => b.dataset.messageId === id) * LINE - 400 / 3;
  const chatAt = (messageId: string | null) => (
    <Conversation
      chat={chat}
      variant="window"
      focusThreadId="t0"
      messageId={messageId}
    />
  );

  it("who came by a link and read on is not moved by a new message (R-2)", async () => {
    serve(1, 450);
    render(chatAt("m0-0100"));
    await screen.findByText("Remark 0 line 100");
    expect(log().scrollTop).toBe(at_("m0-0100"));
    await hint("t0");
    expect(log().scrollTop).toBe(at_("m0-0100"));
    scrollTo(3000);
    messages.push(message(0, 450));
    await hint("t0");
    expect(log().scrollTop).toBe(3000);
    expect(newMessages()).not.toBeNull();
  });

  it("a second link to another message moves the open chat, near or far (R-4)", async () => {
    serve(1, 450);
    const { rerender } = render(chatAt("m0-0300"));
    await screen.findByText("Remark 0 line 300");
    expect(log().scrollTop).toBe(at_("m0-0300"));
    const box = document.querySelector("textarea")!;
    fireEvent.change(box, { target: { value: "half a reply" } });
    rerender(chatAt("m0-0400"));
    await waitFor(() => expect(log().scrollTop).toBe(at_("m0-0400")));
    rerender(chatAt("m0-0020"));
    await screen.findByText("Remark 0 line 20");
    expect(log().scrollTop).toBe(at_("m0-0020"));
    // The same chat, with what was being typed (G-15).
    expect(document.querySelector("textarea")).toBe(box);
    expect(box).toHaveValue("half a reply");
  });

  it("a message too far back: the chat says so and is at its end (R-3)", async () => {
    serve(1, 5400);
    render(chatAt("m0-0040"));
    await screen.findByText("Remark 0 line 5399");
    expect(
      screen.getByText(
        "This message is too far back to open here. The chat is at its newest messages.",
      ),
    ).toHaveAttribute("role", "status");
    expect(bubbles()).toHaveLength(200);
    expect(log().scrollTop).toBe(log().scrollHeight);
  });
});
