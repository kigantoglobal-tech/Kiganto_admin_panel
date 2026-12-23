import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Conversation } from "./Conversation";

// P1-T11 N-3 (P1-T20): Go to from a chat inside the bell closes the bell.

const goTo = vi.fn();
// Stable across renders, as the real providers' values are.
const threads = {
  viewer: {
    personId: "a0000000-0000-4000-8000-000000000002",
    name: "Bharat T.",
    role: "business_head",
  },
  pin: () => true,
  goTo: (...args: unknown[]) => goTo(...args),
  bump: () => {},
};
const badges = { refresh: () => {} };
vi.mock("./PopoverProvider", () => ({ useThreads: () => threads }));
vi.mock("./BadgeProvider", () => ({ useBadges: () => badges }));
vi.mock("./realtime", () => ({
  listenToThread: () => () => {},
  setTyping: vi.fn(),
  setRealtimePerson: vi.fn(),
  teardownRealtime: vi.fn(),
}));
vi.mock("./attachment-action", () => ({ signAttachment: vi.fn() }));
vi.mock("./data", () => ({
  loadConversation: async () => ({
    threads: [],
    messages: [],
    participants: [],
    people: new Map(),
  }),
  loadRights: async () => new Map(),
  markRead: async () => {},
  moveThread: vi.fn(),
  sendReply: vi.fn(),
  watchThread: vi.fn(),
  loadDefaults: async () => null,
  ThreadsError: class extends Error {},
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/inbox",
  useSearchParams: () => new URLSearchParams(),
}));

const MOTORS = {
  key: { recordType: "brand", recordId: "b4", pageKey: null, anchor: null },
  meta: {
    label: "Mock Motors",
    place: "Brand",
    goToHref: "/brands/mock-motors",
    goToLabel: "Go to brand",
    pageKey: "brands",
  },
};

beforeEach(() => goTo.mockReset());
afterEach(cleanup);

describe("Conversation onGoTo", () => {
  it("calls onGoTo after Go to, so the bell closes (P1-T11 N-3)", async () => {
    const onGoTo = vi.fn();
    const onClose = vi.fn();
    render(
      <Conversation
        chat={MOTORS}
        variant="window"
        onClose={onClose}
        onGoTo={onGoTo}
      />,
    );
    const button = await screen.findByRole("button", { name: "Go to brand" });
    await act(async () => button.click());
    expect(goTo).toHaveBeenCalledTimes(1);
    expect(goTo.mock.calls[0][0]).toMatchObject({
      meta: { goToHref: "/brands/mock-motors" },
    });
    expect(onGoTo).toHaveBeenCalledTimes(1);
    expect(goTo.mock.invocationCallOrder[0]).toBeLessThan(
      onGoTo.mock.invocationCallOrder[0],
    );
  });

  it("without onGoTo, Go to still opens the record", async () => {
    render(<Conversation chat={MOTORS} variant="window" />);
    const button = await screen.findByRole("button", { name: "Go to brand" });
    await act(async () => button.click());
    expect(goTo).toHaveBeenCalledTimes(1);
  });

  it("the bell passes its close as onGoTo", async () => {
    const source = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "../notifications/NotificationBell.tsx",
      ),
      "utf8",
    );
    expect(source).toMatch(/<Conversation[\s\S]*?onGoTo=\{close\}[\s\S]*?\/>/);
  });
});
