import { beforeEach, describe, expect, it, vi } from "vitest";
import { listenToPage } from "./realtime";

const app = vi.hoisted(() => ({
  signedIn: true,
  log: [] as string[],
  config: null as unknown,
  hint: null as null | (() => void),
  status: null as null | ((status: string) => void),
  left: null as null | (() => void),
}));
vi.mock("@/components/threads/realtime", () => ({
  ensureRealtimeAuth: async () => app.signedIn,
}));
vi.mock("@/lib/supabase/browser", () => ({
  createClient: () => ({
    channel: (topic: string, params: unknown) => {
      app.log.push(`open ${topic}`);
      app.config = params;
      const channel = {
        on: (_kind: string, _filter: unknown, then: () => void) => {
          app.hint = then;
          return channel;
        },
        subscribe: (then: (status: string) => void) => {
          app.status = then;
          return channel;
        },
      };
      return channel;
    },
    removeChannel: () => {
      app.log.push("close");
      return new Promise<void>((done) => {
        app.left = done;
      });
    },
  }),
}));

const on = { hint: vi.fn(), joined: vi.fn(), lost: vi.fn() };
const settle = () => new Promise((done) => setTimeout(done, 0));

beforeEach(() => {
  app.left?.();
  app.signedIn = true;
  app.log = [];
  app.hint = app.status = app.left = null;
  vi.clearAllMocks();
});

describe("listenToPage", () => {
  it("joins the private channel of the page, and passes on what it says", async () => {
    const stop = listenToPage("tasks", on);
    await settle();
    expect(app.log).toEqual(["open live:tasks"]);
    expect(app.config).toEqual({
      config: { private: true, broadcast: { self: false } },
    });
    app.status?.("SUBSCRIBED");
    app.hint?.();
    app.status?.("CHANNEL_ERROR");
    expect(on.joined).toHaveBeenCalledTimes(1);
    expect(on.hint).toHaveBeenCalledTimes(1);
    expect(on.lost).toHaveBeenCalledTimes(1);
    // Its own leaving is no lost connection.
    stop();
    app.status?.("CLOSED");
    app.hint?.();
    expect(on.lost).toHaveBeenCalledTimes(1);
    expect(on.hint).toHaveBeenCalledTimes(1);
  });

  it("joins again only when the last channel is gone", async () => {
    const stop = listenToPage("tasks", on);
    await settle();
    stop();
    listenToPage("tasks", on);
    await settle();
    expect(app.log).toEqual(["open live:tasks", "close"]);
    app.left?.();
    await settle();
    expect(app.log).toEqual(["open live:tasks", "close", "open live:tasks"]);
  });

  it("never joins without a session", async () => {
    app.signedIn = false;
    listenToPage("tasks", on);
    await settle();
    expect(app.log).toEqual([]);
    expect(on.lost).toHaveBeenCalledTimes(1);
  });
});
