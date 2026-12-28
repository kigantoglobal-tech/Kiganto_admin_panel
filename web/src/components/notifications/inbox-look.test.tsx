import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
  loadRemarksList: async () => ({
    threads: [thread],
    raised: new Set(),
    latest: new Map(),
    people: new Map(),
    cut: false,
  }),
}));
vi.mock("./data", () => ({
  unreadByThread: async () => new Map([["t1", [{ id: "n1" }]]]),
  namesOf: async () => new Map(),
  peopleOfThreads: async () => ({ people: [], raisers: new Map() }),
}));
vi.mock("@/components/alerts/MyAlerts", () => ({
  MyAlerts: () => null,
  useMyAlerts: () => ({ rows: [], open: 3 }),
}));

const markAll = vi.fn(async () => {});
beforeEach(() => {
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
const show = () =>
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
      <InboxLayout />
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
