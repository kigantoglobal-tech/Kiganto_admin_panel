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
import { fakeRest, type Row } from "@/lib/supabase/testing";
import { Conversation } from "./Conversation";

// P5 S-14, A-12: correcting and removing one's own message, reactions and mute, on the real loaders and writers. Only the
// REST API is a stand-in; what the database refuses is tested in supabase/tests/threads/14_message_changes.test.sql.

const ME = "a0000000-0000-4000-8000-000000000002";
const OTHER = "a0000000-0000-4000-8000-000000000003";
const viewer = { personId: ME, name: "Bharat T.", role: "business_head" };
const threads = { viewer, pin: () => true, goTo: () => {}, bump: () => {} };
const badges = { refresh: vi.fn() };
vi.mock("./PopoverProvider", () => ({ useThreads: () => threads }));
vi.mock("./BadgeProvider", () => ({ useBadges: () => badges }));
let changed = () => {};
vi.mock("./realtime", () => ({
  listenToThread: (_: string, on: { onChange: () => void }) => {
    changed = on.onChange;
    return () => {};
  },
  setTyping: vi.fn(),
}));
vi.mock("./attachment-action", () => ({ signAttachment: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/brands",
  useSearchParams: () => new URLSearchParams(),
}));

let tables: Record<string, Row[]>;
let online = true;
/** What was sent to be written. */
let writes: { table: string; values: Row }[] = [];
/** The save arrives, its answer does not. */
let loseAnswer = false;
const LOST = {
  data: null,
  error: { message: "TypeError: Failed to fetch" },
  count: null,
};

function from(table: string) {
  const read = fakeRest(tables).from(table);
  const write = (run: () => Row[]) => {
    const answer = async (one: boolean) => {
      if (!online) return LOST;
      const rows = run();
      if (loseAnswer) return LOST;
      return { data: one ? (rows[0] ?? null) : rows, error: null };
    };
    const tests: ((row: Row) => boolean)[] = [];
    const query = {
      tests,
      eq: (c: string, v: unknown) => {
        tests.push((row) => row[c] === v);
        return query;
      },
      is: (c: string, v: null) => {
        tests.push((row) => (row[c] ?? null) === v);
        return query;
      },
      select: () => query,
      maybeSingle: () => answer(true),
      then: (done: (value: unknown) => unknown) => answer(false).then(done),
    };
    return query;
  };
  const offline = {
    ...Object.fromEntries(
      Object.keys(read).map((name) => [name, () => offline]),
    ),
    then: (done: (value: unknown) => unknown) =>
      Promise.resolve(LOST).then(done),
    maybeSingle: async () => LOST,
  } as unknown as typeof read;
  return {
    ...(online ? read : offline),
    update: (values: Row) => {
      const query = write(() => {
        writes.push({ table, values });
        const hit = tables[table].filter((row) =>
          query.tests.every((test) => test(row)),
        );
        for (const row of hit) {
          // As private.guard_message_write does.
          if ("removed_at" in values) row.body = "";
          else if ("body" in values) {
            row.original_body ??= row.body;
            row.edited_at = new Date().toISOString() + writes.length;
          }
          Object.assign(row, values);
        }
        return hit;
      });
      return query;
    },
    insert: (values: Row) =>
      write(() => {
        writes.push({ table, values });
        tables[table] = [
          ...tables[table],
          { ...values, thread_id: values.thread_id ?? "t1" },
        ];
        return [values];
      }),
  };
}
vi.mock("@/lib/supabase/browser", () => ({
  createClient: () => ({
    from,
    rpc: async (name: string) => ({
      data:
        name === "thread_rights"
          ? [{ can_reply: true, is_participant: true }]
          : [],
      error: null,
    }),
  }),
}));

const at = (minute: number) =>
  new Date(Date.UTC(2026, 0, 1) + minute * 60_000).toISOString();
const message = (id: string, author: string, body: string, n: number): Row => ({
  id,
  thread_id: "t1",
  author_id: author,
  body,
  mentions: null,
  attachments: null,
  kind: "message",
  created_at: at(n),
  updated_at: at(n),
  removed_at: null,
  edited_at: null,
  original_body: null,
});

function serve(type: string, messages: Row[]) {
  tables = {
    threads: [
      {
        id: "t1",
        record_type: "brand",
        record_id: "b4",
        page_key: "brands",
        anchor: null,
        record_label: "Mock Motors",
        type,
        status: "open",
        assignee_id: type === "note" ? null : OTHER,
        due_at: null,
        created_at: at(0),
        last_message_at: at(0),
      },
    ],
    thread_messages: messages,
    message_reactions: [],
    thread_participants: [
      { thread_id: "t1", person_id: ME, role: "raiser", muted: false },
      { thread_id: "t1", person_id: OTHER, role: "watcher", muted: false },
    ],
    people: [
      { id: ME, display_name: "Bharat T.", full_name: "", role: "hr" },
      { id: OTHER, display_name: "Chitra T.", full_name: "", role: "hr" },
    ],
  };
}

const chat = {
  key: { recordType: "brand", recordId: "b4", pageKey: null, anchor: null },
  meta: {
    label: "Mock Motors",
    place: "Brand",
    pageKey: "brands",
    goToLabel: "Go to brand",
    goToHref: "/brands/mock",
  },
};
async function open(waitText: string) {
  const view = render(<Conversation chat={chat as never} variant="window" />);
  await screen.findByText(waitText);
  return view;
}
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const field = () => screen.getByRole("textbox", { name: "Your message" });
const type = (value: string) =>
  fireEvent.change(field(), { target: { value } });
const live = async () => {
  await act(async () => {
    changed();
    await new Promise((done) => setTimeout(done, 200));
  });
};

beforeEach(() => {
  online = true;
  loseAnswer = false;
  writes = [];
  localStorage.clear();
  serve("note", [
    message("m1", ME, "Pause set A", 1),
    message("m2", OTHER, "Which one?", 2),
  ]);
});
afterEach(cleanup);

describe("correcting a message", () => {
  it("only one's own has the buttons", async () => {
    await open("Which one?");
    expect(
      screen.getAllByRole("button", { name: "Edit your message" }),
    ).toHaveLength(1);
    expect(
      screen.getAllByRole("button", { name: "Remove your message" }),
    ).toHaveLength(1);
  });

  it("shows the new wording, that it was edited, and what it said first", async () => {
    await open("Pause set A");
    press("Edit your message");
    expect(field()).toHaveValue("Pause set A");
    expect(field()).toHaveFocus();
    type("Pause set B");
    fireEvent.keyDown(field(), { key: "Enter" });
    await screen.findByText("Pause set B");
    expect(screen.queryByRole("textbox", { name: "Your message" })).toBeNull();
    expect(screen.queryByText(/It said first/)).toBeNull();
    press("Edited (show what it said first)");
    expect(screen.getByText("It said first: Pause set A")).toBeInTheDocument();
  });

  it("an open edit survives a new message, an answer that closes it, a lost connection and a failed save", async () => {
    serve("instruction", [message("m1", ME, "Pause set A", 1)]);
    await open("Pause set A");
    press("Edit your message");
    type("Pause set B, not");

    tables.thread_messages.push(message("m3", OTHER, "On it", 3));
    tables.threads[0].status = "answered";
    await live();
    expect(await screen.findByText("On it")).toBeInTheDocument();
    expect(field()).toHaveValue("Pause set B, not");

    online = false;
    await live();
    expect(
      screen.getByText("The newest messages could not be loaded."),
    ).toBeInTheDocument();
    expect(screen.getByText("On it")).toBeInTheDocument();
    expect(field()).toHaveValue("Pause set B, not");
    press("Save");
    expect(
      await screen.findByText(/The server did not answer/),
    ).toBeInTheDocument();
    expect(field()).toHaveValue("Pause set B, not");

    online = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() =>
      expect(screen.queryByText(/newest messages could not/)).toBeNull(),
    );
    press("Save");
    await screen.findByText("Pause set B, not");
    expect(screen.queryByRole("textbox", { name: "Your message" })).toBeNull();
  });

  it("a save whose answer was lost is not a conflict with itself", async () => {
    await open("Pause set A");
    press("Edit your message");
    type("Pause set B");
    loseAnswer = true;
    press("Save");
    await screen.findByText(/The server did not answer/);
    loseAnswer = false;
    press("Save");
    await waitFor(() =>
      expect(
        screen.queryByRole("textbox", { name: "Your message" }),
      ).toBeNull(),
    );
    expect(screen.getByText("Pause set B")).toBeInTheDocument();
  });

  it("does not write over a newer correction from another window", async () => {
    await open("Pause set A");
    press("Edit your message");
    type("Pause set B");
    Object.assign(tables.thread_messages[0], {
      body: "Pause set C",
      original_body: "Pause set A",
      edited_at: at(9),
      updated_at: at(9),
    });
    press("Save");
    expect(
      await screen.findByText(/changed in another window since you opened it/),
    ).toBeInTheDocument();
    expect(tables.thread_messages[0].body).toBe("Pause set C");
    expect(field()).toHaveValue("Pause set B");
    fireEvent.click(await screen.findByRole("button", { name: "Keep mine" }));
    press("Save");
    await waitFor(() =>
      expect(tables.thread_messages[0].body).toBe("Pause set B"),
    );
  });

  it("closing the chat keeps what was typed; Cancel gives it up", async () => {
    const view = await open("Pause set A");
    press("Edit your message");
    type("Pause set B");
    view.unmount();
    await open("Pause set A");
    press("Edit your message");
    expect(field()).toHaveValue("Pause set B");
    press("Cancel");
    press("Edit your message");
    expect(field()).toHaveValue("Pause set A");
  });

  it("a kept draft does not write over a newer correction either: the form shows both", async () => {
    const view = await open("Pause set A");
    press("Edit your message");
    type("Pause set B");
    view.unmount();
    // Corrected in another window meanwhile.
    Object.assign(tables.thread_messages[0], {
      body: "Pause set C",
      original_body: "Pause set A",
      edited_at: at(9),
      updated_at: at(9),
    });
    await open("Pause set C");
    press("Edit your message");
    expect(field()).toHaveValue("Pause set B");
    expect(screen.getByText(/It now says:/)).toHaveTextContent("Pause set C");
    press("Save");
    expect(
      await screen.findByText(/changed in another window since you opened it/),
    ).toBeInTheDocument();
    expect(tables.thread_messages[0].body).toBe("Pause set C");
    press("Keep mine");
    press("Save");
    await waitFor(() =>
      expect(tables.thread_messages[0].body).toBe("Pause set B"),
    );
  });

  it("an instruction that was answered keeps its wording, and says why", async () => {
    serve("instruction", [
      message("m1", ME, "Pause set A", 1),
      message("m2", OTHER, "Done", 2),
    ]);
    await open("Pause set A");
    press("Edit your message");
    expect(
      screen.getByText(/Somebody has already answered this/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your message" })).toBeNull();
  });
});

describe("removing a message", () => {
  it("asks once, then leaves the marker", async () => {
    await open("Pause set A");
    press("Remove your message");
    expect(writes).toHaveLength(0);
    press("Remove message");
    expect(await screen.findByText("Message removed")).toBeInTheDocument();
    expect(screen.queryByText("Pause set A")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Edit your message" }),
    ).toBeNull();
  });

  it("not what an open remark asks for", async () => {
    serve("instruction", [message("m1", ME, "Pause set A", 1)]);
    await open("Pause set A");
    press("Remove your message");
    expect(
      screen.getByText(/Cancel or resolve the remark first/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove message" })).toBeNull();
  });
});

describe("reactions and mute", () => {
  it("one reaction on somebody else's message, changed and taken back", async () => {
    await open("Which one?");
    press("React to Chitra T.'s message");
    press("Looking");
    const list = await screen.findByRole("list", { name: "Reactions" });
    expect(within(list).getByRole("button")).toHaveTextContent("Looking: You");
    press("React to Chitra T.'s message");
    press("Acknowledged");
    await waitFor(() =>
      expect(within(list).getByRole("button")).toHaveTextContent(
        "Acknowledged: You",
      ),
    );
    await waitFor(() => expect(tables.message_reactions).toHaveLength(1));
    await waitFor(() => expect(tables.message_reactions[0].emoji).toBe("ack"));
    fireEvent.click(within(list).getByRole("button"));
    await waitFor(() => expect(tables.message_reactions[0].emoji).toBe("none"));
    expect(screen.queryByRole("list", { name: "Reactions" })).toBeNull();
  });

  it("the author sees who reacted, by name", async () => {
    tables.message_reactions = [
      { message_id: "m1", person_id: OTHER, emoji: "ack", thread_id: "t1" },
    ];
    await open("Pause set A");
    const list = screen.getByRole("list", { name: "Reactions" });
    expect(list).toHaveTextContent("Acknowledged: Chitra T.");
    expect(within(list).queryByRole("button")).toBeNull();
  });

  it("a reaction that was not saved goes away again, and says so", async () => {
    await open("Which one?");
    online = false;
    press("React to Chitra T.'s message");
    press("Looking");
    expect(
      await screen.findByText(/The server did not answer/),
    ).toBeInTheDocument();
    online = true;
    await live();
    await waitFor(() =>
      expect(screen.queryByRole("list", { name: "Reactions" })).toBeNull(),
    );
  });

  it("a remark with an owner can be muted, a note has nothing to mute", async () => {
    const view = await open("Pause set A");
    expect(screen.queryByRole("button", { name: "Mute" })).toBeNull();
    view.unmount();
    serve("instruction", [message("m1", ME, "Pause set A", 1)]);
    await open("Pause set A");
    fireEvent.click(await screen.findByRole("button", { name: "Mute" }));
    expect(
      await screen.findByRole("button", { name: "Unmute" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/mentions and escalations still do/),
    ).toBeInTheDocument();
    expect(tables.thread_participants.map((p) => p.muted)).toEqual([
      true,
      false,
    ]);
  });
});
