import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNOUT_PATH } from "@/lib/supabase/routes";
import { readDraft, writeDraft } from "./drafts";
import { PopoverProvider, useThreads } from "./PopoverProvider";

const teardownRealtime = vi.fn(async () => {});
const loadThread = vi.fn();
const recordRef = vi.fn(async (thread: unknown) => {
  void thread;
  return { slug: "demo-foods" };
});
type LoadOptions = { link?: { messageId: string | null } };
const loadConversation = vi.fn(async (key: unknown, options?: LoadOptions) => ({
  threads: [],
  messages: [],
  participants: [],
  people: new Map(),
  asked: [key, options],
}));
let search = new URLSearchParams();
let path = "/brands";
const push = vi.fn();
let authListener: ((event: string) => void) | null = null;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => path,
  useSearchParams: () => search,
}));
vi.mock("@/lib/supabase/browser", () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (cb: (event: string) => void) => {
        authListener = cb;
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                authListener = null;
              },
            },
          },
        };
      },
    },
  }),
}));
vi.mock("./realtime", () => ({
  teardownRealtime: () => teardownRealtime(),
  setRealtimePerson: vi.fn(),
  listenToThread: () => () => {},
  setTyping: vi.fn(),
}));
const closedRecord = vi.fn(async (path: string): Promise<object | null> => {
  void path;
  return null;
});
vi.mock("./data", () => ({
  closedRecord: (path: string) => closedRecord(path),
  fetchBadges: async () => new Map(),
  loadThread: (id: string) => loadThread(id),
  recordRef: (thread: unknown) => recordRef(thread),
  loadConversation: (key: unknown, options?: LoadOptions) =>
    loadConversation(key, options),
  loadRights: async () => new Map(),
  markRead: async () => {},
  loadDefaults: async () => null,
  ThreadsError: class extends Error {},
}));

const viewer = {
  personId: "a0000000-0000-4000-8000-000000000002",
  name: "Bharat T.",
  role: "business_head" as const,
};
const other = {
  personId: "a0000000-0000-4000-8000-000000000003",
  name: "Chitra T.",
  role: "digital_marketing_head" as const,
};

const MOTORS = {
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

function GoTo() {
  const { goTo } = useThreads();
  return (
    <button type="button" onClick={() => goTo(MOTORS)}>
      Go to brand
    </button>
  );
}

const LINE = "33333333-3333-4333-8333-333333333333";
function GoToLine() {
  const { goTo } = useThreads();
  return (
    <button
      type="button"
      onClick={() =>
        goTo(MOTORS, {
          id: "t1",
          record_type: "brand",
          record_id: "b4",
          page_key: "brands",
          anchor: `sow_item:${LINE}`,
          record_label: "Mock Motors",
        } as Parameters<typeof goTo>[1])
      }
    >
      Go to the line
    </button>
  );
}

function SignOut() {
  return (
    <form
      action={SIGNOUT_PATH}
      method="post"
      onSubmit={(e) => e.preventDefault()}
    >
      <button type="submit">Sign out</button>
    </form>
  );
}

function Dock() {
  const { dock, pin, dockFull } = useThreads();
  return (
    <>
      <p data-testid="dock">{dock.length}</p>
      <p data-testid="full">{String(dockFull)}</p>
      {["1", "2", "3", "4"].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() =>
            pin({
              key: {
                recordType: "brand",
                recordId: n,
                pageKey: null,
                anchor: null,
              },
              meta: {
                label: `Brand ${n}`,
                place: "Brand",
                goToHref: "/brands",
                goToLabel: "Go to brand",
                pageKey: "brands",
              },
            })
          }
        >
          Pin {n}
        </button>
      ))}
    </>
  );
}

beforeEach(() => {
  search = new URLSearchParams();
  path = "/brands";
  push.mockReset();
  // jsdom has no layout: the outline's scroll is a no-op here.
  Element.prototype.scrollIntoView = vi.fn();
  window.history.replaceState(null, "", "/brands");
  teardownRealtime.mockClear();
  loadThread.mockReset();
  loadConversation.mockClear();
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(cleanup);

describe("PopoverProvider", () => {
  it("removes every Realtime channel and clears drafts and the dock on sign-out", async () => {
    writeDraft(viewer.personId, "brand|b1||", "half a reply");
    render(
      <PopoverProvider viewer={viewer}>
        <SignOut />
        <Dock />
      </PopoverProvider>,
    );
    await act(async () =>
      screen.getByRole("button", { name: "Pin 1" }).click(),
    );
    expect(
      sessionStorage.getItem(`kiganto.remarks.dock.${viewer.personId}`),
    ).toContain("Brand 1");
    await act(async () =>
      screen.getByRole("button", { name: "Sign out" }).click(),
    );
    expect(teardownRealtime).toHaveBeenCalled();
    expect(readDraft(viewer.personId, "brand|b1||")).toBe("");
    expect(
      sessionStorage.getItem(`kiganto.remarks.dock.${viewer.personId}`),
    ).toBeNull();
  });

  it("docks 3 chats and says so on a 4th (N15)", async () => {
    render(
      <PopoverProvider viewer={viewer}>
        <Dock />
      </PopoverProvider>,
    );
    for (const n of ["1", "2", "3", "4"]) {
      await act(async () =>
        screen.getByRole("button", { name: `Pin ${n}` }).click(),
      );
    }
    expect(screen.getByTestId("dock")).toHaveTextContent("3");
    expect(screen.getByTestId("full")).toHaveTextContent("true");
    expect(
      screen
        .getAllByRole("alert")
        .some((el) =>
          el.textContent?.includes(
            "The dock holds 3 chats. Close one to pin another.",
          ),
        ),
    ).toBe(true);
  });

  it("opens the no-access panel for a ?thread= link the person cannot read, without its text (N3)", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    search = new URLSearchParams({ thread: id });
    loadThread.mockResolvedValue(null);
    render(
      <PopoverProvider viewer={viewer}>
        <p>Page</p>
      </PopoverProvider>,
    );
    expect(
      await screen.findByRole("dialog", { name: "No access to this remark" }),
    ).toBeInTheDocument();
    expect(loadThread).toHaveBeenCalledWith(id);
    // Nothing says which record it is on, so there is no link that leads nowhere (S-12).
    expect(screen.queryByRole("link", { name: "Request access" })).toBeNull();
  });

  it("offers to ask for the record that the address names, not to the Portal Admin (S-12)", async () => {
    search = new URLSearchParams({
      thread: "11111111-1111-4111-8111-111111111111",
    });
    loadThread.mockResolvedValue(null);
    closedRecord.mockResolvedValue({
      scopeType: "project",
      reference: "PRJ-0001",
    });
    const { unmount } = render(
      <PopoverProvider viewer={viewer}>
        <p>Page</p>
      </PopoverProvider>,
    );
    expect(
      await screen.findByRole("link", { name: "Request access" }),
    ).toHaveAttribute("href", "/no-access?project=PRJ-0001");
    unmount();
    closedRecord.mockClear();
    render(
      <PopoverProvider viewer={{ ...viewer, role: "portal_admin" }}>
        <p>Page</p>
      </PopoverProvider>,
    );
    await screen.findByRole("dialog", { name: "No access to this remark" });
    expect(closedRecord).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Request access" })).toBeNull();
    closedRecord.mockResolvedValue(null);
  });

  it("a second link to another message of the same remark reaches the open window (P5-T01 R-4)", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const msg = (n: number) => `2222222${n}-2222-4222-8222-222222222222`;
    loadThread.mockResolvedValue({
      id,
      record_type: "brand",
      record_id: "b4",
      page_key: "brands",
      anchor: null,
      record_label: "Mock Motors",
    });
    const page = () => (
      <PopoverProvider viewer={viewer}>
        <p data-remark-anchor="brand|b4||">Page</p>
      </PopoverProvider>
    );
    search = new URLSearchParams({ thread: id, msg: msg(1) });
    const { rerender } = render(page());
    expect(
      await screen.findByRole("dialog", { name: "Mock Motors" }),
    ).toBeInTheDocument();
    const links = () =>
      loadConversation.mock.calls.flatMap(([, options]) =>
        options?.link ? [options.link.messageId] : [],
      );
    await waitFor(() => expect(links()).toEqual([msg(1)]));
    search = new URLSearchParams({ thread: id, msg: msg(2) });
    rerender(page());
    await waitFor(() => expect(links()).toEqual([msg(1), msg(2)]));
    // The same link again is not another one.
    rerender(page());
    await act(async () => {});
    expect(loadThread).toHaveBeenCalledTimes(2);
  });

  it("never shows one person's drafts or dock to the next person on this browser (review L-1)", async () => {
    writeDraft(viewer.personId, "brand|b1||", "Bharat's half reply");
    sessionStorage.setItem(
      `kiganto.remarks.dock.${viewer.personId}`,
      JSON.stringify([]),
    );
    render(
      <PopoverProvider viewer={other}>
        <Dock />
      </PopoverProvider>,
    );
    await act(async () => {});
    expect(readDraft(viewer.personId, "brand|b1||")).toBe("");
    expect(readDraft(other.personId, "brand|b1||")).toBe("");
    expect(
      sessionStorage.getItem(`kiganto.remarks.dock.${viewer.personId}`),
    ).toBeNull();
  });

  it("clears drafts, the dock and Realtime when the session ends without the sign-out form", async () => {
    render(
      <PopoverProvider viewer={viewer}>
        <Dock />
      </PopoverProvider>,
    );
    await act(async () =>
      screen.getByRole("button", { name: "Pin 1" }).click(),
    );
    writeDraft(viewer.personId, "brand|b1||", "half a reply");
    expect(authListener).not.toBeNull();
    await act(async () => authListener?.("SIGNED_OUT"));
    expect(readDraft(viewer.personId, "brand|b1||")).toBe("");
    expect(
      sessionStorage.getItem(`kiganto.remarks.dock.${viewer.personId}`),
    ).toBeNull();
    expect(teardownRealtime).toHaveBeenCalled();
  });

  it("Go to from the chat of a brand leads to the SOW line a remark is on (audit S-7)", async () => {
    const page = () => (
      <PopoverProvider viewer={viewer}>
        <GoToLine />
      </PopoverProvider>
    );
    const { unmount } = render(page());
    const click = () =>
      act(async () =>
        screen.getByRole("button", { name: "Go to the line" }).click(),
      );
    await click();
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/brands/demo-foods?line=${LINE}`),
    );
    unmount();
    push.mockClear();
    // The address cannot be read (no connection): the record itself.
    recordRef.mockRejectedValueOnce(new Error("offline"));
    render(page());
    await click();
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/brands/mock-motors"),
    );
  });

  it("Go to outlines the record on the destination page, never the row on the page being left (review D-1)", async () => {
    const anchor = "brand|b4||";
    const { rerender } = render(
      <PopoverProvider viewer={viewer}>
        <GoTo />
        <ul>
          <li data-remark-anchor={anchor} data-testid="old-row">
            Mock Motors
          </li>
        </ul>
      </PopoverProvider>,
    );
    await act(async () =>
      screen.getByRole("button", { name: "Go to brand" }).click(),
    );
    expect(push).toHaveBeenCalledWith("/brands/mock-motors");
    // Navigation is still under way: nothing on the old page is outlined.
    await act(async () => {
      await new Promise((done) => setTimeout(done, 200));
    });
    expect(screen.getByTestId("old-row")).not.toHaveAttribute("data-outlined");

    // The destination commits: new URL, new path, the record's header.
    window.history.pushState(null, "", "/brands/mock-motors");
    path = "/brands/mock-motors";
    rerender(
      <PopoverProvider viewer={viewer}>
        <GoTo />
        <header data-remark-anchor={anchor} data-testid="new-header">
          Mock Motors
        </header>
      </PopoverProvider>,
    );
    await act(async () => {
      await new Promise((done) => setTimeout(done, 300));
    });
    expect(screen.getByTestId("new-header")).toHaveAttribute(
      "data-outlined",
      "true",
    );
  });

  it("Go to gives up quietly when the destination never arrives", async () => {
    render(
      <PopoverProvider viewer={viewer}>
        <GoTo />
        <p data-remark-anchor="brand|b4||" data-testid="old-row">
          Mock Motors
        </p>
      </PopoverProvider>,
    );
    vi.useFakeTimers();
    try {
      await act(async () =>
        screen.getByRole("button", { name: "Go to brand" }).click(),
      );
      await act(async () => {
        vi.advanceTimersByTime(6_000);
      });
      expect(screen.getByTestId("old-row")).not.toHaveAttribute(
        "data-outlined",
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
