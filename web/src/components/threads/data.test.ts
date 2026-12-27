import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAll } from "@/lib/supabase/read-all";
import { fakeRest, type Row } from "@/lib/supabase/testing";
import {
  closedRecord,
  LIST_LIMIT,
  loadConversation,
  loadOlder,
  loadRemarksList,
  markRead,
  MESSAGE_PAGE,
  recordRef,
  unreadRemarkCount,
} from "./data";
import type { ConversationKey } from "./model";

// P5-T01 M-1: a long chat lost its newest remarks, because it was read from its beginning and the API gives at most
// 1,000 rows. These tests run the loaders on a stand-in that cuts its answers as the API does.
let rest: ReturnType<typeof fakeRest>;
const rpc = vi.fn(async () => ({ data: null, error: null }));
vi.mock("@/lib/supabase/browser", () => ({
  createClient: () => ({
    from: (table: string) => rest.from(table),
    rpc: (...args: unknown[]) => rpc(...(args as [])),
  }),
}));

const BRAND: ConversationKey = {
  recordType: "brand",
  recordId: "b1",
  pageKey: null,
  anchor: null,
};
const ME = "p1";
const at = (minute: number) =>
  new Date(Date.UTC(2026, 0, 1) + minute * 60_000)
    .toISOString()
    .replace("Z", "+00:00");
const pad = (n: number) => String(n).padStart(5, "0");

/** `count` remarks a day apart; each with an opening, its system line of the same moment, and `replies`. */
function chat(count: number, replies = 0, over: Row = {}) {
  const threads: Row[] = [];
  const messages: Row[] = [];
  const participants: Row[] = [];
  for (let i = 0; i < count; i += 1) {
    const id = `t${pad(i)}`;
    const start = i * 1440;
    threads.push({
      id,
      record_type: "brand",
      record_id: "b1",
      page_key: "brands",
      anchor: null,
      record_label: "Demo Foods",
      type: "note",
      status: "open",
      assignee_id: null,
      due_at: null,
      created_at: at(start),
      last_message_at: at(start + replies),
      ...over,
    });
    for (let n = 0; n <= replies; n += 1)
      messages.push({
        id: `m${pad(i)}-${pad(n)}`,
        thread_id: id,
        author_id: ME,
        body: `${i}/${n}`,
        kind: "message",
        created_at: at(start + n),
      });
    messages.push({
      id: `m${pad(i)}-system`,
      thread_id: id,
      author_id: ME,
      body: "raised",
      kind: "system",
      created_at: at(start),
    });
    participants.push({ thread_id: id, person_id: ME, role: "raiser" });
  }
  return { threads, messages, participants };
}
function serve({ threads, messages, participants }: ReturnType<typeof chat>) {
  rest = fakeRest({
    threads,
    thread_messages: messages,
    message_reactions: [],
    thread_participants: participants,
    people: [{ id: ME, display_name: "Asha T.", full_name: "", role: "hr" }],
  });
}
const inOrder = (rows: { created_at: string; id: string }[]) =>
  rows.every(
    (m, i) =>
      i === 0 ||
      rows[i - 1].created_at < m.created_at ||
      (rows[i - 1].created_at === m.created_at && rows[i - 1].id < m.id),
  );

beforeEach(() => rpc.mockClear());

describe("a long chat", () => {
  it("with 101 remarks shows the newest one", async () => {
    serve(chat(101));
    const data = await loadConversation(BRAND);
    expect(data.threads).toHaveLength(101);
    expect(data.threads[0].id).toBe("t00100");
    expect(data.messages.at(-1)?.thread_id).toBe("t00100");
    // 202 messages: two are left for "Show older messages".
    expect(data.messages).toHaveLength(MESSAGE_PAGE);
    expect(data.older).toBe(true);
    expect(data.participants).toHaveLength(101);
    expect(data.people.get(ME)?.name).toBe("Asha T.");
  });

  it("with 2,601 messages ends with the newest, in order and without a gap", async () => {
    serve(chat(1, 2599));
    const { messages, older } = await loadConversation(BRAND);
    expect(messages.at(-1)?.body).toBe("0/2599");
    expect(messages).toHaveLength(MESSAGE_PAGE);
    expect(messages[0].body).toBe("0/2400");
    expect(older).toBe(true);
    expect(inOrder(messages)).toBe(true);
  });

  it("a short one is whole, and has nothing older", async () => {
    serve(chat(3, 2));
    const data = await loadConversation(BRAND);
    expect(data.messages).toHaveLength(12);
    expect(data.older).toBe(false);
  });

  it("older messages come page by page until the first one, none missing and none twice", async () => {
    const long = chat(250, 3);
    serve(long);
    const start = await loadConversation(BRAND);
    let { messages, older } = start;
    const ids = start.threads.map((t) => t.id);
    let pages = 0;
    while (older) {
      const more = await loadOlder(ids, messages[0]);
      messages = [...more.messages, ...messages];
      older = more.older;
      pages += 1;
      expect(pages).toBeLessThan(20);
    }
    expect(messages).toHaveLength(long.messages.length);
    expect(new Set(messages.map((m) => m.id)).size).toBe(messages.length);
    // Also where a remark and its system line have the same time.
    expect(inOrder(messages)).toBe(true);
    // No address holds more than a hundred ids.
    expect(Math.max(...rest.asked.map((a) => a.ids))).toBeLessThanOrEqual(100);
  });

  it("read again it keeps everything on the screen, and has what is new", async () => {
    const long = chat(1, 3000);
    serve(long);
    const first = await loadConversation(BRAND);
    const more = await loadOlder(["t00000"], first.messages[0]);
    long.messages.push({
      id: "new",
      thread_id: "t00000",
      author_id: ME,
      body: "new",
      kind: "message",
      created_at: at(5000),
    });
    const again = await loadConversation(BRAND, {
      shown: {
        ...first,
        messages: [...more.messages, ...first.messages],
        older: more.older,
      },
    });
    expect(again.messages).toHaveLength(2 * MESSAGE_PAGE + 1);
    expect(again.messages[0].id).toBe(more.messages[0].id);
    expect(again.messages.at(-1)?.id).toBe("new");
    expect(again.older).toBe(true);
  });

  it("only the remarks of this record, page or element", async () => {
    const other = chat(1, 0, { anchor: "competitor:1" });
    other.threads.push(
      { ...other.threads[0], id: "else", record_id: "b2", anchor: null },
      {
        ...other.threads[0],
        id: "page",
        record_type: "page",
        record_id: null,
        anchor: null,
      },
    );
    serve(other);
    const of = async (key: Partial<ConversationKey>) =>
      (await loadConversation({ ...BRAND, ...key })).threads.map((t) => t.id);
    expect(await of({})).toEqual(["t00000"]);
    expect(await of({ anchor: "competitor:1" })).toEqual(["t00000"]);
    expect(await of({ anchor: "competitor:2" })).toEqual([]);
    expect(
      await of({ recordType: "page", recordId: null, pageKey: "brands" }),
    ).toEqual(["page"]);
  });
});

describe("a chat that was read far back, read again (R-3)", () => {
  const readBack = async () => {
    const long = chat(1, 3000);
    for (const m of long.messages) m.updated_at = m.created_at;
    serve(long);
    const shown = await loadConversation(BRAND, {
      link: { threadId: null, messageId: "m00000-00100" },
    });
    expect(shown.messages).toHaveLength(2901);
    rest.asked.length = 0;
    return { long, shown };
  };
  const messageRows = () =>
    rest.asked
      .filter((a) => a.table === "thread_messages")
      .reduce((sum, a) => sum + a.rows, 0);

  it("asks for the last page, not for everything, and keeps the rest", async () => {
    const { long, shown } = await readBack();
    long.messages.push({
      ...long.messages[0],
      id: "new",
      created_at: at(5000),
      updated_at: at(5000),
    });
    const again = await loadConversation(BRAND, { shown });
    expect(again.messages).toHaveLength(2902);
    expect(again.messages[0].id).toBe("m00000-00100");
    expect(again.messages.at(-1)?.id).toBe("new");
    expect(inOrder(again.messages)).toBe(true);
    expect(messageRows()).toBeLessThanOrEqual(MESSAGE_PAGE + 5);
  });

  it("has what was edited or removed further up", async () => {
    const { long, shown } = await readBack();
    const old = long.messages.find((m) => m.id === "m00000-00500")!;
    Object.assign(old, {
      body: "",
      removed_at: at(4000),
      updated_at: at(4000),
    });
    const again = await loadConversation(BRAND, { shown });
    expect(
      again.messages.find((m) => m.id === "m00000-00500")?.removed_at,
    ).toBe(at(4000));
    expect(messageRows()).toBeLessThanOrEqual(MESSAGE_PAGE + 5);
  });

  it("has every message of an old remark that was not here before, and none of one that is gone", async () => {
    const { long, shown } = await readBack();
    long.threads.push({ ...long.threads[0], id: "added", created_at: at(700) });
    long.messages.push({
      ...long.messages[0],
      id: "added-1",
      thread_id: "added",
      created_at: at(700),
    });
    const with_ = await loadConversation(BRAND, { shown });
    expect(with_.messages).toHaveLength(2902);
    long.threads.splice(0, 1);
    const without = await loadConversation(BRAND, { shown: with_ });
    expect(without.messages.map((m) => m.id)).toEqual(["added-1"]);
  });

  it("after more new messages than one read gives, has no gap", async () => {
    const { long, shown } = await readBack();
    for (let n = 0; n < 5600; n += 1)
      long.messages.push({
        ...long.messages[0],
        id: `late-${pad(n)}`,
        created_at: at(5000 + n),
      });
    const again = await loadConversation(BRAND, { shown });
    expect(again.older).toBe(true);
    expect(again.messages.every((m) => m.id.startsWith("late-"))).toBe(true);
    expect(again.messages.at(-1)?.id).toBe("late-05599");
  });
});

describe("unread messages above what is loaded (R-1)", () => {
  /** One remark of 400 messages by somebody else, read up to its `upTo`th. */
  const readUpTo = (upTo: number | null) => {
    const long = chat(1, 399);
    for (const m of long.messages) m.author_id = "p2";
    long.participants.push(
      {
        thread_id: "t00000",
        person_id: ME,
        role: "assignee",
        last_read_at: upTo === null ? null : at(upTo),
      },
      // What somebody else has read says nothing about me.
      { thread_id: "t00000", person_id: "p3", last_read_at: at(0) },
    );
    long.participants.shift();
    serve(long);
    return long;
  };
  const above = async () =>
    (await loadConversation(BRAND, { unreadFor: ME })).unread;

  it("counts them, and names the oldest", async () => {
    readUpTo(187);
    // 200 are loaded, from message 200 on.
    expect(await above()).toEqual({
      count: 12,
      more: false,
      first: { threadId: "t00000", messageId: "m00000-00188" },
    });
  });

  it("never opened: all of them", async () => {
    readUpTo(null);
    expect(await above()).toMatchObject({ count: 200 });
  });

  it("not the person's own, not removed ones, not system lines", async () => {
    const long = readUpTo(187);
    long.messages[190].author_id = ME;
    long.messages[191].removed_at = at(500);
    long.messages[192].kind = "system";
    expect(await above()).toMatchObject({ count: 9 });
  });

  it("nothing when all of them are read or loaded, or the remark is not theirs", async () => {
    readUpTo(200);
    expect(await above()).toBeNull();
    readUpTo(350);
    expect(await above()).toBeNull();
    const long = readUpTo(null);
    long.participants.shift();
    expect(await above()).toBeNull();
  });

  it("each remark by its own last reading", async () => {
    const long = chat(3, 199);
    for (const m of long.messages) m.author_id = "p2";
    // The first is read to its end, the second to its middle.
    long.participants[0].last_read_at = at(1000);
    long.participants[1].last_read_at = at(1440 + 149);
    serve(long);
    const unread = await above();
    // 200 of the third are loaded with its system line; the rest is above.
    expect(unread?.first.messageId).toBe("m00001-00150");
    expect(unread?.count).toBe(51);
  });
});

describe("a link to an old message", () => {
  const open = (threadId: string | null, messageId: string | null) =>
    loadConversation(BRAND, { link: { threadId, messageId } });

  it("reads the chat back to it, without a gap to the end", async () => {
    serve(chat(400, 3));
    const { messages, linked, older } = await open("t00100", "m00100-00002");
    expect(linked).toBe("m00100-00002");
    expect(messages[0].id).toBe("m00100-00002");
    expect(messages.at(-1)?.thread_id).toBe("t00399");
    // From the third of its messages on, then 5 of every later remark.
    expect(messages).toHaveLength(2 + 299 * 5);
    expect(older).toBe(true);
    expect(inOrder(messages)).toBe(true);
  });

  it("the very first message has nothing before it", async () => {
    serve(chat(150, 1));
    const { messages, older } = await open("t00000", "m00000-00000");
    expect(messages).toHaveLength(450);
    expect(older).toBe(false);
  });

  it("of a remark only: its first message when it is not among the newest, else the end of the chat", async () => {
    serve(chat(300));
    expect((await open("t00010", null)).linked).toBe("m00010-00000");
    const near = await open("t00299", null);
    expect(near.linked).toBeNull();
    expect(near.messages).toHaveLength(MESSAGE_PAGE);
  });

  it("beyond 5,000 messages says so, and does not read them (R-3)", async () => {
    serve(chat(1, 5599));
    const data = await open("t00000", "m00000-00040");
    expect(data).toMatchObject({ tooFar: true, linked: null, older: true });
    expect(data.messages).toHaveLength(MESSAGE_PAGE);
    expect(data.messages.at(-1)?.id).toBe("m00000-05599");
    expect(rest.asked.reduce((sum, a) => sum + a.rows, 0)).toBeLessThan(
      MESSAGE_PAGE + 10,
    );
    // Just within reach.
    const near = await open("t00000", "m00000-00600");
    expect(near).toMatchObject({ tooFar: false, linked: "m00000-00600" });
    expect(near.messages).toHaveLength(5000);
  });

  it("that is in another conversation, or gone, opens the end of the chat", async () => {
    const long = chat(300);
    long.messages.push({
      id: "elsewhere",
      thread_id: "of-another-record",
      created_at: at(1),
    });
    serve(long);
    for (const id of ["elsewhere", "no-such-message"]) {
      const data = await open(null, id);
      expect(data.linked, id).toBeNull();
      expect(data.messages, id).toHaveLength(MESSAGE_PAGE);
    }
  });
});

describe("the Remarks list", () => {
  it("knows every remark the person raised, also of more than 1,000 (L-7)", async () => {
    const long = chat(1500);
    // One busy remark had more than 1,000 messages: the others still show theirs.
    for (let n = 0; n < 1200; n += 1)
      long.messages.push({
        id: `busy-${n}`,
        thread_id: "t01499",
        kind: "message",
        body: "busy",
        author_id: ME,
        created_at: at(1499 * 1440 + 1 + n),
      });
    serve(long);
    const list = await loadRemarksList(ME);
    expect(list.threads).toHaveLength(LIST_LIMIT);
    expect(list.threads[0].id).toBe("t01499");
    expect(list.raised.size).toBe(LIST_LIMIT);
    expect(list.latest.size).toBe(LIST_LIMIT);
    expect(list.latest.get("t01499")?.id).toBe("busy-1199");
    expect(list.latest.get("t01200")?.body).toBe("1200/0");
    expect(list.cut).toBe(true);
  });

  it("raised is not the same as being on it", async () => {
    const few = chat(2);
    few.participants[1].role = "watcher";
    serve(few);
    const list = await loadRemarksList(ME);
    expect([...list.raised]).toEqual(["t00000"]);
    expect(list.cut).toBe(false);
  });
});

it("counts every remark with something unread", async () => {
  rest = fakeRest({
    notifications: Array.from({ length: 2400 }, (_, i) => ({
      id: pad(i),
      thread_id: i % 4 === 3 ? null : `t${i % 1200}`,
      read_at: i < 1200 ? null : at(1),
    })),
  });
  expect(await unreadRemarkCount()).toBe(900);
});

it("marks every remark read, 200 at a time", async () => {
  await markRead(Array.from({ length: 450 }, (_, i) => `t${i}`));
  const sizes = (
    rpc.mock.calls as unknown as [string, { p_thread_ids: string[] }][]
  ).map(([, args]) => args.p_thread_ids.length);
  expect(sizes).toEqual([200, 200, 50]);
});

describe("readAll", () => {
  const rows = (n: number) =>
    fakeRest({ x: Array.from({ length: n }, (_, i) => ({ id: pad(i) })) });
  it.each([0, 1, 999, 1000, 1001, 2500])("%i rows", async (n) => {
    const { from } = rows(n);
    const found = await readAll((a, b) =>
      from("x").select().order("id").range(a, b),
    );
    expect(found?.rows).toHaveLength(n);
    expect(found?.cut).toBe(false);
  });
  it("stops where it is told to, and says so", async () => {
    const { from } = rows(5000);
    const found = await readAll(
      (a, b) => from("x").select().order("id").range(a, b),
      2000,
    );
    expect(found).toMatchObject({ cut: true });
    expect(found?.rows).toHaveLength(2000);
  });
  it("a part that fails is no answer, not a short one", async () => {
    let part = 0;
    expect(
      await readAll(async () => {
        part += 1;
        return part === 1
          ? { data: Array.from({ length: 1000 }, () => ({})), error: null }
          : { data: null, error: { code: "57014" } };
      }),
    ).toBeNull();
  });
});

describe("what the address of a record needs (audit S-7)", () => {
  const ID = "a0000000-0000-4000-8000-000000000002";
  it("reads the brand's slug, the deal's and the project's code, and the campaign of a creator in it", async () => {
    rest = fakeRest({
      brands: [{ id: "b1", slug: "demo-foods" }],
      opportunities_public: [{ id: "o1", code: "OPP-1" }],
      projects: [{ id: "p1", code: "PRJ-1" }],
      campaign_creators: [{ id: ID, campaign_id: "c1" }],
    });
    const ref = (
      record_type: string,
      record_id: string | null,
      anchor: string | null = null,
    ) => recordRef({ record_type, record_id, anchor });
    expect(await ref("brand", "b1")).toEqual({
      slug: "demo-foods",
      campaign: null,
    });
    expect(await ref("brand", "b1", `campaign_creator:${ID}`)).toEqual({
      slug: "demo-foods",
      campaign: "c1",
    });
    expect(await ref("opportunity", "o1")).toEqual({ code: "OPP-1" });
    expect(await ref("project", "p1")).toEqual({ code: "PRJ-1" });
    expect(await ref("project", "none")).toEqual({ code: null });
    expect(await ref("meeting", "m1")).toEqual({});
    expect(await ref("page", null)).toEqual({});
  });
});

describe("the closed record that an address names (S-12)", () => {
  const answer = (row: object | null) =>
    rpc.mockResolvedValue({ data: row && [row], error: null } as never);
  const nothing = () => answer(null);

  it("is a brand or a project the person cannot open", async () => {
    answer({ has_access: false });
    expect(await closedRecord("/brands/demo-foods")).toEqual({
      scopeType: "brand",
      reference: "demo-foods",
    });
    expect(await closedRecord("/tech/projects/PRJ-0001")).toEqual({
      scopeType: "project",
      reference: "PRJ-0001",
    });
    expect(rpc).toHaveBeenLastCalledWith("access_target", {
      p_scope_type: "project",
      p_ref: "PRJ-0001",
    });
    nothing();
  });

  it("is none when they can open it, and on every other page", async () => {
    answer({ has_access: true });
    expect(await closedRecord("/brands/demo-foods")).toBeNull();
    rpc.mockClear();
    for (const path of ["/", "/brands", "/projects/new", "/tasks/KG-1"])
      expect(await closedRecord(path)).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    nothing();
  });
});
