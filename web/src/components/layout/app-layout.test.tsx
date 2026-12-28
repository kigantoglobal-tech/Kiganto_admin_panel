import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { AppShell } from "@/components/layout/AppShell";
import { meFor, stubMatchMedia } from "@/components/layout/testing";
import { MeUnavailableError } from "@/lib/auth/me";
import { APP_ROLES, navForRole } from "@/lib/nav";
import AppLayout from "@/app/(app)/layout";

const getMe = vi.fn();
const getClaims = vi.fn();
vi.mock("@/lib/auth/me", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/me")>()),
  getMe: () => getMe(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims } }),
}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ configured: true }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/layout/search-action", () => ({
  searchRecords: vi.fn(),
}));
// The remarks layer (P1-T10) reads the database from the browser; it has its
// own tests in components/threads. Here it only passes the shell through.
vi.mock("@/components/threads/PopoverProvider", () => ({
  PopoverProvider: ({ children }: { children: ReactNode }) => children,
  useThreadsOptional: () => null,
}));
vi.mock("@/components/threads/RemarksList", () => ({
  RemarksButton: () => null,
}));
// The alerts layer (P4-T12) likewise; tested in components/alerts.
vi.mock("@/components/alerts", () => ({
  AlertsProvider: ({ children }: { children: ReactNode }) => children,
  AlertPopover: () => null,
}));
// The notifications layer (P1-T11) likewise; tested in components/notifications.
vi.mock("@/components/notifications/NotificationsProvider", () => ({
  NotificationsProvider: ({ children }: { children: ReactNode }) => children,
  // The sidebar's Inbox dot (P1-T19): unknown here, so no dot.
  useUnreadCount: () => null,
  useNotificationsOptional: () => null,
}));
vi.mock("@/components/notifications/NotificationBell", () => ({
  NotificationBell: () => null,
}));
// Live pages (P5 live) likewise; tested in components/live.
vi.mock("@/components/live/LiveUpdates", () => ({ LiveUpdates: () => null }));

/** The layout is <Suspense><SignedInShell/></Suspense>: run the inner server component. */
async function signedInShell(): Promise<ReactElement> {
  const suspense = AppLayout({ children: <p>Page</p> }) as ReactElement<{
    children: ReactElement<{ children: ReactNode }>;
  }>;
  const inner = suspense.props.children;
  const component = inner.type as (props: {
    children: ReactNode;
  }) => Promise<ReactElement>;
  return component(inner.props);
}

beforeAll(() => {
  stubMatchMedia(false);
});
beforeEach(() => {
  getMe.mockReset();
  getClaims.mockReset();
  getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } }, error: null });
});
afterEach(cleanup);

describe("(app) layout", () => {
  it("sends a session without a person to /no-access, whatever the token says", async () => {
    getMe.mockResolvedValue(null);
    await expect(signedInShell()).rejects.toThrow("NEXT_REDIRECT /no-access");
  });

  it("sends a request with no session to /login", async () => {
    getMe.mockResolvedValue(null);
    getClaims.mockResolvedValue({ data: null, error: null });
    await expect(signedInShell()).rejects.toThrow("NEXT_REDIRECT /login");
  });

  it("shows the error state, not a guessed role, when the person cannot be read", async () => {
    getMe.mockImplementation(async () => {
      throw new MeUnavailableError("public.me() failed (XX000).");
    });
    render(await signedInShell());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Kiganto OS could not load your account",
    );
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("lets other errors through to the error boundary", async () => {
    getMe.mockImplementation(async () => {
      throw new TypeError("boom");
    });
    await expect(signedInShell()).rejects.toThrow("boom");
  });

  it.each(APP_ROLES)(
    "builds the %s shell from people.role only",
    async (role) => {
      getMe.mockResolvedValue(meFor(role));
      const shell = (await signedInShell()) as ReactElement<{
        entries: unknown;
        person: unknown;
      }>;
      expect(shell.type).toBe(AppShell);
      expect(shell.props.entries).toEqual(navForRole(role));
      // Only display fields reach the browser: no ids, grants or employment data.
      expect(Object.keys(shell.props.person as object).sort()).toEqual([
        "email",
        "initials",
        "name",
        "roleLabel",
      ]);
    },
  );

  it("passes the home department, so a team lead gets their department's page", async () => {
    getMe.mockResolvedValue(meFor("team_lead", "social_media"));
    const shell = (await signedInShell()) as ReactElement<{ entries: unknown }>;
    expect(shell.props.entries).toEqual(
      navForRole("team_lead", { department: "social_media" }),
    );
  });

  it("renders the shell with the person's name and role", async () => {
    getMe.mockResolvedValue(meFor("account_manager"));
    render(await signedInShell());
    expect(screen.getByRole("banner")).toHaveTextContent("Asha Test");
    expect(screen.getByRole("banner")).toHaveTextContent("Account Manager");
    expect(screen.getByRole("main")).toHaveTextContent("Page");
  });
});
