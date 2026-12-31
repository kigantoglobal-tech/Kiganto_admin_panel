import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatSummary } from "@/components/chats/model";
import { changeUnsent, clearUnsent } from "@/components/chats/unsent";
import { InboxLayout } from "./InboxLayout";
import {
  NotificationsContext,
  type NotificationsContextValue,
} from "./NotificationsProvider";

// The Inbox as the design has it (P:853-926): its title, counts and Mark all read in the list, Details in the chat's head.

const thread = {
  id: "t1",
  record_type: "brand",
  record_id: "b1",
  page_key: "brands",
  anchor: null,
  record_label: "Demo Foods",
  type: "question",
  status: "open",
  assignee_id: "p1",
  due_at: null,
  priority: null,
  created_at: "2026-12-22T10:00:00Z",
  last_message_at: "2026-12-22T10:00:00Z",
};
const wide = vi.hoisted(() => ({ matches: (query: string) => !!query }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const threads = { viewer: { personId: "p1", name: "", role: "employee" } };
vi.mock("@/components/threads/PopoverProvider", () => ({
  useThreads: () => threads,
  chatForThread: async () => ({
    key: {},
    meta: { goToHref: "/brands/demo-foods", goToLabel: "Go to brand" },
  }),
}));
vi.mock("@/components/threads/Conversation", () => ({
  Conversation: ({ headActions }: { headActions?: React.ReactNode }) => (
    <header aria-label="Head of the chat">{headActions}</header>
  ),
  RecordIcon: () => null,
}));
vi.mock("@/components/threads/data", () => ({
  LIST_LIMIT: 300,
  loadRemarksList: () => reads.remarks(),
}));
vi.mock("./data", () => ({
  unreadByThread: async () => new Map([["t1", [{ id: "n1" }]]]),
  namesOf: async () => new Map(),
  peopleOfThreads: async () => ({ people: [], raisers: new Map() }),
}));
vi.mock("@/components/chats/data", () => ({
  ChatsError: Error,
  CHAT_LIST: 300,
  loadChats: () => reads.chats(),
  loadColleagues: async () => [],
  markChatRead: async () => {},
  searchChatMessages: async () => new Set(),
}));
vi.mock("@/components/chats/useChatNews", () => ({ useChatNews: () => 0 }));
vi.mock("@/components/alerts/MyAlerts", () => ({
  MyAlerts: () => null,
  useMyAlerts: () => ({ rows: [], open: 3 }),
}));

/** Chats between people (Q-51): one from a colleague, unread, and a muted group. */
const summary = (over: Partial<ChatSummary>): ChatSummary => ({
  id: "c1",
  kind: "direct",
  name: "Jai T.",
  muted: false,
  isOwner: false,
  members: 2,
  unread: 0,
  called: false,
  lastAt: "2026-12-22T09:00:00Z",
  last: { authorId: "p9", author: "Jai T.", body: "See you at 4" },
  person: { id: "p9", about: "Employee · SEO", here: true },
  ...over,
});
let chats: ChatSummary[] = [];
/** The two halves of the list; a test makes one fail or wait. */
const reads = {
  remarks: async (): Promise<unknown> => ({}),
  chats: async (): Promise<unknown> => ({}),
};
vi.mock("@/components/chats/ChatView", () => ({
  ChatView: ({ chatId }: { chatId: string }) => <p>Chat {chatId}</p>,
}));
vi.mock("@/components/chats/ChatDetails", () => ({ ChatDetails: () => null }));

const markAll = vi.fn(async () => {});
beforeEach(() => {
  chats = [];
  clearUnsent();
  reads.chats = async () => ({ chats, cut: false });
  reads.remarks = async () => ({
    threads: [thread],
    raised: new Set(),
    latest: new Map(),
    people: new Map(),
    cut: false,
  });
  wide.matches = (query) => query.includes("min-width");
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: wide.matches(query),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const show = (props: React.ComponentProps<typeof InboxLayout> = {}) =>
  render(
    <NotificationsContext.Provider
      value={
        {
          version: 1,
          rows: [],
          names: new Map(),
          loaded: true,
          markAll,
        } as unknown as NotificationsContextValue
      }
    >
      <InboxLayout {...props} />
    </NotificationsContext.Provider>,
  );

it("has the title, the counts and Mark all read in the list, and the number of an open tab", async () => {
  const { container } = show();
  expect(
    await screen.findByText("1 unread · 1 waiting for you"),
  ).toBeInTheDocument();
  const list = container.querySelector('[role="tablist"]')!.parentElement!;
  expect(
    within(list).getByRole("heading", { level: 1, name: "Inbox" }),
  ).toBeInTheDocument();
  fireEvent.click(within(list).getByRole("button", { name: "Mark all read" }));
  expect(markAll).toHaveBeenCalledExactlyOnceWith("read");
  expect(screen.getByRole("tab", { name: "Chats1" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Alerts3" })).toBeInTheDocument();
});

it("an empty pane leads to what waits for me", async () => {
  show();
  fireEvent.click(
    await screen.findByRole("button", { name: "Show the 1 waiting for you" }),
  );
  expect(
    screen.getByRole("button", { name: "Waiting for me 1" }),
  ).toHaveAttribute("aria-pressed", "true");
});

it("Details is a button of the chat, and hides the panel", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: /^Demo Foods/ }));
  const head = await screen.findByLabelText("Head of the chat");
  expect(
    screen.getByRole("complementary", { name: "Details" }),
  ).toBeInTheDocument();
  const button = within(head).getByRole("button", { name: "Details" });
  expect(button).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(button);
  expect(screen.queryByRole("complementary", { name: "Details" })).toBeNull();
});

it("on a phone the chat has no list beside it, and the page still has its title", async () => {
  wide.matches = () => false;
  show();
  fireEvent.click(await screen.findByRole("button", { name: /^Demo Foods/ }));
  await screen.findByLabelText("Head of the chat");
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Details" })).toBeNull();
});

it("chats with colleagues stand among the remarks, unread first, and have a filter of their own", async () => {
  chats = [
    summary({ unread: 2 }),
    summary({
      id: "c2",
      kind: "group",
      name: "Diwali plan",
      muted: true,
      unread: 5,
      members: 3,
      last: { authorId: "p1", author: "Me", body: "Done" },
      person: null,
    }),
  ];
  show();
  await screen.findByText("Jai: See you at 4");
  const list = screen.getByRole("list", { name: "Conversations" });
  const rows = within(list).getAllByRole("button");
  expect(rows.map((r) => r.getAttribute("data-conversation-row"))).toEqual([
    "brand|b1||",
    "chat:c1",
    "chat:c2",
  ]);
  expect(rows[1]).toHaveAccessibleName(/^Jai T\., 2 unread\..*Employee · SEO/);
  // A muted group is not counted and does not come first.
  expect(rows[2]).toHaveAccessibleName(
    /^Diwali plan\..*You: Done.*Muted\..*Group · 3 people/,
  );
  expect(screen.getByRole("tab", { name: "Chats2" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "People 2" }));
  expect(within(list).getAllByRole("button")).toHaveLength(2);
  fireEvent.click(within(list).getByRole("button", { name: /^Jai T/ }));
  expect(await screen.findByText("Chat c1")).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Chats1" })).toBeInTheDocument();
});

it("a link opens its chat, also one that is not in the list", async () => {
  show({ initialChat: { chatId: "c7", messageId: null } });
  expect(await screen.findByText("Chat c7")).toBeInTheDocument();
});

it("New chat opens a window with a search for people", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "New chat" }));
  const dialog = await screen.findByRole("dialog", { name: "New chat" });
  expect(
    within(dialog).getByRole("searchbox", { name: "Search people" }),
  ).toBeInTheDocument();
});

it("says nothing about how many there are while the chats are still coming", async () => {
  let answer: (value: unknown) => void = () => {};
  reads.chats = () => new Promise((done) => (answer = done));
  reads.remarks = async () => ({
    threads: [],
    raised: new Set(),
    latest: new Map(),
    people: new Map(),
    cut: false,
  });
  show();
  // Long enough for the remarks to be there.
  await act(() => new Promise((done) => setTimeout(done, 200)));
  expect(screen.getByText("Loading conversations…")).toBeInTheDocument();
  expect(screen.getByText("Loading counts…")).toBeInTheDocument();
  expect(screen.queryByText("No conversations yet")).toBeNull();
  await act(async () => answer({ chats: [], cut: false }));
  expect(screen.getByText("No conversations yet")).toBeInTheDocument();
});

it("one half that cannot be read does not hide the other", async () => {
  chats = [summary({})];
  reads.remarks = async () => Promise.reject(new Error("no"));
  show();
  expect(await screen.findByText("Jai: See you at 4")).toBeInTheDocument();
  expect(screen.getByText(/^Your remarks could not be loaded\./)).toBeVisible();
  expect(screen.getByText("Counts could not be loaded")).toBeInTheDocument();
});

it("says that older chats are not in the list", async () => {
  chats = [summary({})];
  reads.chats = async () => ({ chats, cut: true });
  show();
  expect(
    await screen.findByText(/^Only the 300 chats with the newest messages/),
  ).toBeInTheDocument();
});

it("a chat with a message that did not arrive says so", async () => {
  chats = [summary({})];
  show();
  await screen.findByText("Jai: See you at 4");
  expect(screen.queryByText("Not sent")).toBeNull();
  act(() =>
    changeUnsent("p1", "c1", () => [
      {
        id: "m1",
        body: "x",
        mentions: [],
        attachments: [],
        replyTo: null,
        failed: true,
      },
    ]),
  );
  expect(screen.getByText("Not sent")).toBeInTheDocument();
});
