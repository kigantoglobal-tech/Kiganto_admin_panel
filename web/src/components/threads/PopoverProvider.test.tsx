import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNOUT_PATH } from "@/lib/supabase/routes";
import { readDraft, writeDraft } from "./drafts";
import { PopoverProvider, useThreads } from "./PopoverProvider";

const teardownRealtime = vi.fn(async () => {});
const loadThread = vi.fn();
let search = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/brands",
  useSearchParams: () => search,
}));
vi.mock("./realtime", () => ({
  teardownRealtime: () => teardownRealtime(),
  setRealtimePerson: vi.fn(),
  listenToThread: () => () => {},
  setTyping: vi.fn(),
}));
vi.mock("./data", () => ({
  fetchBadges: async () => new Map(),
  loadThread: (id: string) => loadThread(id),
  brandSlug: async () => "demo-foods",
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

const viewer = {
  personId: "a0000000-0000-4000-8000-000000000002",
  name: "Bharat T.",
  role: "business_head" as const,
};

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
  teardownRealtime.mockClear();
  loadThread.mockReset();
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(cleanup);

describe("PopoverProvider", () => {
  it("removes every Realtime channel and clears drafts and the dock on sign-out", async () => {
    writeDraft("brand|b1||", "half a reply");
    render(
      <PopoverProvider viewer={viewer}>
        <SignOut />
        <Dock />
      </PopoverProvider>,
    );
    await act(async () =>
      screen.getByRole("button", { name: "Pin 1" }).click(),
    );
    expect(sessionStorage.getItem("kiganto.remarks.dock")).toContain("Brand 1");
    await act(async () =>
      screen.getByRole("button", { name: "Sign out" }).click(),
    );
    expect(teardownRealtime).toHaveBeenCalled();
    expect(readDraft("brand|b1||")).toBe("");
    expect(sessionStorage.getItem("kiganto.remarks.dock")).toBeNull();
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
    expect(
      screen.getByRole("link", { name: "Request access" }),
    ).toHaveAttribute("href", "/no-access");
  });
});
