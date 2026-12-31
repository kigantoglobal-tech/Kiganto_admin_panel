import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Shortcuts } from "@/components/layout/Shortcuts";
import { navForRole } from "@/lib/nav";
import { InboxLayout } from "./InboxLayout";
import type { NotificationRow } from "./model";
import {
  NotificationsContext,
  type NotificationsContextValue,
} from "./NotificationsProvider";

// P5 F-5: the Inbox has letters of its own (H snoozes). One that follows G is not its own: G then H goes home.

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
const threads = { viewer: { personId: "p1", name: "", role: "employee" } };
vi.mock("@/components/threads/PopoverProvider", () => ({
  useThreads: () => threads,
}));
vi.mock("@/components/threads/Conversation", () => ({
  Conversation: () => null,
}));
const never = () => new Promise(() => {});
vi.mock("@/components/threads/data", () => ({
  loadRemarksList: () => never(),
}));
vi.mock("./data", () => ({
  unreadByThread: () => never(),
  namesOf: () => never(),
}));
vi.mock("@/components/chats/data", () => ({
  ChatsError: Error,
  loadChats: () => never(),
  markChatRead: async () => {},
  searchChatMessages: async () => new Set(),
}));
vi.mock("@/components/chats/useChatNews", () => ({ useChatNews: () => 0 }));
vi.mock("@/components/alerts/MyAlerts", () => ({
  MyAlerts: () => null,
  useMyAlerts: () => ({ rows: [], count: 0 }),
}));

const row = {
  id: "n1",
  kind: "task_due_soon",
  reason: "assigned",
  title: "KG-7 is due tomorrow",
  link_path: "/tasks/KG-7",
  priority: "normal",
  created_at: new Date().toISOString(),
} as unknown as NotificationRow;

beforeEach(() => {
  push.mockReset();
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  render(
    <NotificationsContext.Provider
      value={
        {
          version: 1,
          rows: [row],
          names: new Map(),
          loaded: true,
        } as unknown as NotificationsContextValue
      }
    >
      <InboxLayout initialTab="updates" />
      <Shortcuts
        entries={navForRole("employee")}
        role="employee"
        open={false}
        onOpenChange={() => {}}
      />
    </NotificationsContext.Provider>,
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const press = (key: string) => fireEvent.keyDown(document.body, { key });

it("G then H goes home from the Updates tab", () => {
  press("j");
  press("g");
  press("h");
  expect(push).toHaveBeenCalledExactlyOnceWith("/");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("H alone still snoozes the chosen line", () => {
  press("j");
  press("h");
  expect(push).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});
