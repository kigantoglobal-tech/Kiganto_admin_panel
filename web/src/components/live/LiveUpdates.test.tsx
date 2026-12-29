import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hints } from "./engine";
import { LiveLine, LiveUpdates } from "./LiveUpdates";

const app = vi.hoisted(() => ({
  path: "/tasks",
  router: { refresh: vi.fn(), push: vi.fn(), replace: vi.fn() },
  on: null as unknown as Hints,
  pages: [] as string[],
  person: null as null | ((what: string) => void),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => app.path,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => app.router,
}));
const copy = vi.hoisted(() => ({
  from: null as number | null,
  late: null as null | (() => void),
}));
vi.mock("@/components/layout/WayBack", () => ({
  copyReadAt: () => copy.from,
  noteRead: vi.fn(),
  onLateCopy: (listener: () => void) => {
    copy.late = listener;
    return () => {
      copy.late = null;
    };
  },
}));
const session = vi.hoisted(() => ({ now: "signed-in" }));
vi.mock("@/lib/connection", () => ({
  checkSession: async () => session.now,
  useConnection: () => "ok",
}));
vi.mock("./realtime", () => ({
  listenToPage: (page: string, on: Hints) => {
    app.pages.push(page);
    app.on = on;
    return () => {};
  },
}));
vi.mock("@/components/notifications/realtime", () => ({
  listenToPerson: (_id: string, listener: (what: string) => void) => {
    app.person = listener;
    return () => {
      app.person = null;
    };
  },
}));

const ID = "a0000000-0000-4000-8000-000000000001";
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-28T10:12:00Z"));
  app.path = "/tasks";
  app.pages = [];
  app.person = null;
  copy.from = null;
  session.now = "signed-in";
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("LiveUpdates", () => {
  it("says when the page was read, and that it is live", async () => {
    render(<LiveUpdates role="founder" personId={ID} />);
    expect(screen.getByText("Updated 3:42 pm")).toBeInTheDocument();
    await act(async () => app.on.joined());
    expect(screen.getByText("Live · updated 3:42 pm")).toBeInTheDocument();
    expect(app.pages).toEqual(["tasks"]);
    expect(app.person).toBeNull();
  });

  it("reads the page again after a hint, and says the new time", async () => {
    render(<LiveUpdates role="founder" personId={ID} />);
    await act(async () => app.on.joined());
    await wait(5 * 60_000);
    await act(async () => app.on.hint());
    await wait(2_000);
    expect(app.router.refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Live · updated 3:47 pm")).toBeInTheDocument();
  });

  it.each(["unknown", "signed-out"])(
    "leaves the page alone after Back while the session is %s",
    async (now) => {
      copy.from = Date.parse("2026-12-28T10:00:00Z");
      session.now = now;
      render(<LiveUpdates role="founder" personId={ID} />);
      await act(async () => app.on.joined());
      await wait(40_000);
      expect(app.router.refresh).not.toHaveBeenCalled();
      expect(screen.getByText("Live · updated 3:30 pm")).toBeInTheDocument();
      session.now = "signed-in";
      await wait(20_000);
      expect(app.router.refresh).toHaveBeenCalledTimes(1);
    },
  );

  it("reads a page again when it hears late that Back brought it, also one without a line", async () => {
    app.path = "/people";
    render(<LiveUpdates role="founder" personId={ID} />);
    await wait(10_000);
    expect(app.router.refresh).not.toHaveBeenCalled();
    copy.from = Date.parse("2026-12-28T10:00:00Z");
    act(() => copy.late?.());
    await wait(10_000);
    expect(app.router.refresh).toHaveBeenCalledTimes(1);
  });

  it("listens to the person's own channel too on their Overview", async () => {
    app.path = "/";
    render(<LiveUpdates role="founder" personId={ID} />);
    expect(app.pages).toEqual(["overview"]);
    await wait(6_000);
    await act(async () => app.person?.("remarks"));
    await wait(2_000);
    expect(app.router.refresh).not.toHaveBeenCalled();
    await act(async () => app.person?.("notifications"));
    await wait(2_000);
    expect(app.router.refresh).toHaveBeenCalledTimes(1);
  });

  it("is not there on a page that is not told", () => {
    app.path = "/people";
    const { container } = render(<LiveUpdates role="founder" personId={ID} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("LiveLine", () => {
  const readAt = Date.parse("2026-12-28T10:12:00Z");
  it("says a lost connection, and that changes wait", () => {
    const { container } = render(
      <LiveLine view={{ state: "lost", readAt, waiting: true }} />,
    );
    expect(container).toHaveTextContent(
      "Not live · updated 3:42 pm · changes show when you are done",
    );
  });
  it("shows nothing before it knows the time", () => {
    const { container } = render(
      <LiveLine view={{ state: "live", readAt: null, waiting: false }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
