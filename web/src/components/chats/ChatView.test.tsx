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
import { ThreadsError } from "@/components/threads/data";
import { ChatView } from "./ChatView";
import type { ChatMessage, ChatPerson, ChatSummary } from "./model";
import { clearUnsent } from "./unsent";

// The chat between people (Q-51) over a stand-in for its reads and writes; what the database refuses is tested in
// supabase/tests/chats/01_chats.test.sql.

const ME = "a0000000-0000-4000-8000-000000000001";
const threads = { viewer: { personId: ME, name: "Esha T.", role: "hr" } };
vi.mock("@/components/threads/PopoverProvider", () => ({
  useThreads: () => threads,
}));
vi.mock("@/components/threads/attachment-action", () => ({
  signAttachment: vi.fn(),
}));
let hint: (what: string) => void = () => {};
vi.mock("@/components/notifications/realtime", () => ({
  listenToPerson: (_: string, on: (what: string) => void) => {
    hint = on;
    return () => {};
  },
}));

let chat: ChatSummary | null;
let people: ChatPerson[];
let messages: ChatMessage[];
let refuse: string | null;
const read = vi.fn();
const calls = vi.fn();
vi.mock("./data", async (original) => {
  const real = await original<typeof import("./data")>();
  const act = async (...what: unknown[]) => {
    calls(...what);
    if (refuse) throw new real.ChatsError(refuse);
  };
  return {
    ...real,
    loadChat: async () => chat,
    loadChatPeople: async () => people,
    loadMessages: async () => ({ messages: [...messages], older: false }),
    loadChanges: async () => [...messages],
    loadQuoted: async () => [],
    peopleOf: async () => new Map(),
    markChatRead: async (...what: unknown[]) => read(...what),
    sendMessage: async (input: {
      id: string;
      body: string;
      replyTo: string | null;
      mentions: string[];
    }) => {
      await act("send", input.body, input.replyTo, input.mentions);
      const row = message({
        id: input.id,
        body: input.body,
        author_id: ME,
        reply_to_id: input.replyTo,
        created_at: new Date().toISOString(),
      });
      messages.push(row);
      return row;
    },
    removeChatMessage: async (id: string) => {
      await act("remove", id);
      const at = messages.findIndex((m) => m.id === id);
      messages[at] = {
        ...messages[at],
        body: "",
        removed_at: new Date().toISOString(),
      };
      return messages[at];
    },
    renameChat: (id: string, name: string, seen: string) =>
      act("rename", id, name, seen),
    removeFromChat: (id: string, person: string) => act("out", id, person),
    leaveChat: (id: string) => act("leave", id),
    muteChat: (id: string, _: string, muted: boolean) => act("mute", id, muted),
  };
});

const message = (over: Partial<ChatMessage>): ChatMessage => ({
  id: "m1",
  chat_id: "c1",
  author_id: "p2",
  body: "Is the plan ready?",
  kind: "message",
  mentions: null,
  attachments: null,
  reply_to_id: null,
  created_at: "2026-12-30T05:00:00Z",
  removed_at: null,
  ...over,
});
const person = (over: Partial<ChatPerson>): ChatPerson => ({
  id: "p2",
  name: "Jai T.",
  about: "Employee · SEO",
  isOwner: false,
  here: true,
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  clearUnsent();
  read.mockReset();
  calls.mockReset();
  refuse = null;
  chat = {
    id: "c1",
    kind: "group",
    name: "Diwali plan",
    muted: false,
    isOwner: true,
    members: 3,
    unread: 1,
    called: false,
    lastAt: "2026-12-30T05:00:00Z",
    last: { authorId: "p2", author: "Jai T.", body: "Is the plan ready?" },
    person: null,
  };
  people = [
    person({ id: ME, name: "Esha T.", isOwner: true }),
    person({}),
    person({ id: "p3", name: "Harish T." }),
  ];
  messages = [message({})];
});
afterEach(cleanup);

const field = () => screen.getByRole("textbox", { name: "Message" });
async function open(props: Partial<Parameters<typeof ChatView>[0]> = {}) {
  render(<ChatView chatId="c1" {...props} />);
  await screen.findByRole("textbox", { name: "Message" });
}

describe("ChatView", () => {
  it("shows the chat, says who reads it, and marks it read up to its newest message", async () => {
    await open();
    expect(
      screen.getByRole("heading", { name: "Diwali plan" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Group · 3 people")).toBeInTheDocument();
    expect(
      screen.getByText("Only the people in this chat can read it."),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(read).toHaveBeenCalledWith("c1", "2026-12-30T05:00:00Z"),
    );
    expect(field()).toHaveFocus();
    // Nothing of a remark: no owner, status or reply-by.
    expect(
      screen.queryByRole("button", { name: /Resolve|remark/i }),
    ).toBeNull();
  });

  it("stays unread in a tab behind others", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await open();
    expect(read).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("Enter sends, the message stands on the right, and an answer quotes", async () => {
    await open();
    fireEvent.click(
      screen.getByRole("button", { name: /^Reply ?to Jai T\.'s message/ }),
    );
    expect(
      screen.getByText("Answering Jai T.: Is the plan ready?"),
    ).toBeInTheDocument();
    fireEvent.change(field(), { target: { value: "Nearly" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    const own = await waitFor(() => {
      const el = document.querySelector('[data-own="true"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(calls).toHaveBeenCalledWith("send", "Nearly", "m1", []);
    expect(within(own).getByText("Jai T.: Is the plan ready?")).toBeVisible();
    expect(field()).toHaveValue("");
    expect(screen.queryByText(/^Answering/)).toBeNull();
  });

  it("a message that is refused stays, with the reason and Retry", async () => {
    await open();
    refuse = "That was a lot of messages in a minute.";
    fireEvent.change(field(), { target: { value: "One more" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(refuse);
    refuse = null;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(document.querySelector("[data-pending]")).toBeNull(),
    );
    expect(screen.getAllByText("One more")).toHaveLength(1);
  });

  it('"@" offers the people in the group only', async () => {
    await open();
    const box = field() as HTMLTextAreaElement;
    fireEvent.change(box, {
      target: { value: "@ha", selectionStart: 3 },
    });
    const option = await screen.findByRole("option", { name: /Harish T\./ });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.mouseDown(option);
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith("send", "@Harish T.", null, ["p3"]),
    );
  });

  it("a message that comes in does not move the choice in the list of names", async () => {
    people.push(person({ id: "p4", name: "Hari S.", about: "Finance" }));
    await open();
    fireEvent.change(field(), { target: { value: "@ha", selectionStart: 3 } });
    await screen.findByRole("option", { name: /Hari S\./ });
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    const chosen = () => screen.getByRole("option", { selected: true });
    expect(chosen()).toHaveTextContent("Hari S.");
    messages.push(
      message({ id: "m2", body: "Hello?", created_at: "2026-12-30T06:00:00Z" }),
    );
    people = [...people];
    act(() => hint("chats"));
    await screen.findByText("Hello?");
    // Longer than the list waits before it looks for names again.
    await act(() => new Promise((done) => setTimeout(done, 250)));
    expect(chosen()).toHaveTextContent("Hari S.");
  });

  it("a mention that a correction made is read too, though no message is unread", async () => {
    chat = { ...chat!, unread: 0 };
    await open();
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    act(() => hint("chats"));
    await act(() => new Promise((done) => setTimeout(done, 150)));
    expect(read).toHaveBeenCalledTimes(1);
    chat = { ...chat!, called: true };
    act(() => hint("chats"));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  });

  it("a message that failed is still there after another chat was open, and only for its writer", async () => {
    refuse = "The server did not answer.";
    const first = render(<ChatView chatId="c1" />);
    await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(field(), { target: { value: "Do not lose me" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("button", { name: "Retry" });
    first.unmount();
    refuse = null;
    await open();
    expect(screen.getByText("Do not lose me")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(document.querySelector("[data-pending]")).toBeNull(),
    );
    expect(calls).toHaveBeenLastCalledWith("send", "Do not lose me", null, []);
  });

  it("correcting with the name of somebody who just left says that they are not in this chat", async () => {
    messages = [message({ author_id: ME, body: "Who comes?" })];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Edit your message" }));
    const form = screen.getByRole("form", { name: "Edit your message" });
    const text = within(form).getByRole("textbox", { name: "Your message" });
    fireEvent.change(text, { target: { value: "@ha", selectionStart: 3 } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Harish/ }));
    people = people.filter((p) => p.id !== "p3");
    act(() => hint("chats"));
    await act(() => new Promise((done) => setTimeout(done, 150)));
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "Harish T. is not in this chat",
    );
  });

  it("a long name without a space wraps in the lines of the group", async () => {
    const line = `Esha T. renamed the group to ${"x".repeat(80)}.`;
    messages.push(message({ id: "s1", kind: "system", body: line }));
    await open();
    expect(screen.getByText(line).closest("li")).toHaveClass("wrap-anywhere");
  });

  it("a hint brings in what others wrote", async () => {
    await open();
    messages.push(
      message({ id: "m2", body: "Hello?", created_at: "2026-12-30T06:00:00Z" }),
    );
    act(() => hint("chats"));
    expect(await screen.findByText("Hello?")).toBeInTheDocument();
  });

  it("who is not in it any more keeps nothing of it on the screen", async () => {
    await open();
    chat = null;
    people = [];
    act(() => hint("chats"));
    expect(
      await screen.findByText("You cannot open this chat"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Is the plan ready?")).toBeNull();
    expect(screen.queryByText("Diwali plan")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("removes one's own message after asking once", async () => {
    messages = [message({ author_id: ME, body: "Wrong chat" })];
    await open();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove your message" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove message" }));
    expect(await screen.findByText("Message removed")).toBeInTheDocument();
    expect(screen.queryByText("Wrong chat")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Edit your message" }),
    ).toBeNull();
  });

  it("nobody writes to a colleague who has left", async () => {
    chat = {
      ...chat!,
      kind: "direct",
      name: "Jai T.",
      isOwner: false,
      person: { id: "p2", about: "Employee · SEO", here: false },
    };
    render(<ChatView chatId="c1" />);
    expect(
      await screen.findByText(/Jai T\. has left the company, so nobody/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("Is the plan ready?")).toBeInTheDocument();
  });
});

describe("its details", () => {
  async function details() {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    const dialog = await screen.findByRole("dialog", { name: "Details" });
    await within(dialog).findByText("Harish T.");
    return within(dialog);
  }

  it("the owner renames, adds and removes", async () => {
    const box = await details();
    fireEvent.click(box.getByRole("button", { name: "Rename" }));
    fireEvent.change(box.getByRole("textbox", { name: "Group name" }), {
      target: { value: "Diwali 2027" },
    });
    fireEvent.click(box.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith(
        "rename",
        "c1",
        "Diwali 2027",
        "Diwali plan",
      ),
    );
    expect(box.getByRole("button", { name: "Add people" })).toBeInTheDocument();
    fireEvent.click(await box.findByRole("button", { name: "Remove Jai T." }));
    expect(
      box.getByText(/They will not be able to read anything in this group/),
    ).toBeInTheDocument();
    fireEvent.click(box.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(calls).toHaveBeenCalledWith("out", "c1", "p2"));
  });

  it("a form for the name that was opened before another rename shows both, and does not write over it", async () => {
    const box = await details();
    fireEvent.click(box.getByRole("button", { name: "Rename" }));
    fireEvent.change(box.getByRole("textbox", { name: "Group name" }), {
      target: { value: "Mine" },
    });
    chat = { ...chat!, name: "Theirs" };
    act(() => hint("chats"));
    expect(await box.findByText("Theirs")).toBeInTheDocument();
    fireEvent.click(box.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(calls).toHaveBeenLastCalledWith(
        "rename",
        "c1",
        "Mine",
        "Diwali plan",
      ),
    );
  });

  it("and keeps mine only when I say so", async () => {
    const box = await details();
    fireEvent.click(box.getByRole("button", { name: "Rename" }));
    fireEvent.change(box.getByRole("textbox", { name: "Group name" }), {
      target: { value: "Mine" },
    });
    chat = { ...chat!, name: "Theirs" };
    act(() => hint("chats"));
    fireEvent.click(await box.findByRole("button", { name: "Keep mine" }));
    fireEvent.click(box.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(calls).toHaveBeenLastCalledWith("rename", "c1", "Mine", "Theirs"),
    );
  });

  it("a member mutes and leaves, and has no button of the owner", async () => {
    chat = { ...chat!, isOwner: false };
    people = people.map((p) => ({ ...p, isOwner: p.id === "p3" }));
    const box = await details();
    expect(
      box.queryByRole("button", { name: /Rename|Add people|Remove|Make/ }),
    ).toBeNull();
    expect(box.getByText(/Harish T\. owns this group/)).toBeInTheDocument();
    fireEvent.click(box.getByRole("button", { name: "Mute" }));
    await waitFor(() => expect(calls).toHaveBeenCalledWith("mute", "c1", true));
    refuse = "This chat is not there, or you are not in it.";
    fireEvent.click(box.getByRole("button", { name: "Leave group" }));
    fireEvent.click(box.getByRole("button", { name: "Leave group" }));
    expect(await box.findByRole("alert")).toHaveTextContent(refuse);
  });
});

it("the forms of a remark show the words of a refused chat", async () => {
  const { ChatsError } = await import("./data");
  expect(new ChatsError("Not in this chat: Asha T.")).toBeInstanceOf(
    ThreadsError,
  );
});
