import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const activeDeviceFor = vi.fn<(endpoint: string) => Promise<boolean>>();
vi.mock("./data", () => ({
  activeDeviceFor: (endpoint: string) => activeDeviceFor(endpoint),
}));

const {
  pushState,
  reconcilePush,
  releaseBrowserPush,
  turnOffPush,
  turnOnPush,
} = await import("./push");

const KEY = "B".padEnd(87, "A");
const OWNER_KEY = "kiganto.push.owner";

/** A fake browser: one service worker registration, subscriptions with numbered endpoints. */
class FakeBrowser {
  current: FakeSubscription | null = null;
  made = 0;
  unsubscribed: string[] = [];
  posts: { body: Record<string, unknown>; keepalive: boolean }[] = [];
  answers: number[] = [];

  subscription(endpoint: string): FakeSubscription {
    const sub: FakeSubscription = {
      endpoint,
      toJSON: () => ({
        endpoint,
        keys: { p256dh: "B".padEnd(87, "k"), auth: "a".repeat(22) },
      }),
      unsubscribe: async () => {
        this.unsubscribed.push(endpoint);
        if (this.current === sub) this.current = null;
        return true;
      },
    };
    return sub;
  }

  install() {
    const reg = {
      pushManager: {
        getSubscription: async () => this.current,
        subscribe: async () => {
          this.made += 1;
          this.current = this.subscription(
            `https://fcm.googleapis.com/fcm/send/device-${this.made}`,
          );
          return this.current;
        },
      },
    };
    Object.defineProperty(window, "isSecureContext", {
      value: true,
      configurable: true,
    });
    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: async () => reg,
        register: async () => reg,
        ready: Promise.resolve(reg),
      },
      configurable: true,
    });
    Object.defineProperty(window, "PushManager", {
      value: class {},
      configurable: true,
    });
    Object.defineProperty(window, "Notification", {
      value: {
        permission: "granted",
        requestPermission: async () => "granted",
      },
      configurable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        this.posts.push({
          body: JSON.parse(String(init.body)) as Record<string, unknown>,
          keepalive: !!init.keepalive,
        });
        const status = this.answers.shift() ?? 200;
        return {
          ok: status >= 200 && status < 300,
          status,
          type: "basic",
        } as Response;
      }),
    );
  }
}

interface FakeSubscription {
  endpoint: string;
  toJSON: () => { endpoint: string; keys: { p256dh: string; auth: string } };
  unsubscribe: () => Promise<boolean>;
}

let browser: FakeBrowser;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", KEY);
  window.localStorage.clear();
  activeDeviceFor.mockReset();
  browser = new FakeBrowser();
  browser.install();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const owner = () =>
  JSON.parse(window.localStorage.getItem(OWNER_KEY) ?? "null") as {
    person: string;
    endpoint: string;
  } | null;

describe("pushState (QA D1: the stored row, not just the browser)", () => {
  it("is off when the browser has a subscription the server does not list", async () => {
    browser.current = browser.subscription(
      "https://fcm.googleapis.com/fcm/send/x",
    );
    expect(
      await pushState([
        {
          endpoint: "https://fcm.googleapis.com/fcm/send/x",
          expired_at: "2026-12-01",
        },
      ]),
    ).toBe("off");
    activeDeviceFor.mockResolvedValue(false);
    expect(await pushState()).toBe("off");
  });

  it("is on when the server holds an active row for this endpoint", async () => {
    browser.current = browser.subscription(
      "https://fcm.googleapis.com/fcm/send/x",
    );
    expect(
      await pushState([
        { endpoint: "https://fcm.googleapis.com/fcm/send/x", expired_at: null },
      ]),
    ).toBe("on");
    activeDeviceFor.mockResolvedValue(true);
    expect(await pushState()).toBe("on");
  });

  it("is off with no browser subscription", async () => {
    expect(await pushState([])).toBe("off");
  });
});

describe("turnOnPush", () => {
  it.each([
    [503, "try_again"],
    [401, "signed_out"],
    [400, "failed"],
  ])(
    "a %i undoes the browser subscription and keeps no owner",
    async (status, want) => {
      browser.answers = [status];
      expect(await turnOnPush("p-a")).toBe(want);
      expect(browser.current).toBeNull();
      expect(browser.unsubscribed).toEqual([
        "https://fcm.googleapis.com/fcm/send/device-1",
      ]);
      expect(owner()).toBeNull();
    },
  );

  it("a 409 unsubscribes, subscribes again with a new endpoint and stores that", async () => {
    browser.answers = [409, 200];
    expect(await turnOnPush("p-a")).toBe("on");
    expect(browser.unsubscribed).toEqual([
      "https://fcm.googleapis.com/fcm/send/device-1",
    ]);
    expect(browser.posts.map((p) => p.body.endpoint)).toEqual([
      "https://fcm.googleapis.com/fcm/send/device-1",
      "https://fcm.googleapis.com/fcm/send/device-2",
    ]);
    expect(owner()).toEqual({
      person: "p-a",
      endpoint: "https://fcm.googleapis.com/fcm/send/device-2",
    });
  });

  it("two 409s give up and leave no subscription", async () => {
    browser.answers = [409, 409];
    expect(await turnOnPush("p-a")).toBe("taken");
    expect(browser.current).toBeNull();
    expect(owner()).toBeNull();
  });

  it("never reuses a subscription this browser holds for someone else", async () => {
    browser.current = browser.subscription(
      "https://fcm.googleapis.com/fcm/send/of-a",
    );
    window.localStorage.setItem(
      OWNER_KEY,
      JSON.stringify({
        person: "p-a",
        endpoint: "https://fcm.googleapis.com/fcm/send/of-a",
      }),
    );
    expect(await turnOnPush("p-b")).toBe("on");
    expect(browser.unsubscribed).toEqual([
      "https://fcm.googleapis.com/fcm/send/of-a",
    ]);
    expect(browser.posts[0].body.endpoint).toBe(
      "https://fcm.googleapis.com/fcm/send/device-1",
    );
    expect(owner()?.person).toBe("p-b");
  });

  it("refuses a push service that is not on the list, before sending it", async () => {
    browser.current = browser.subscription("https://push.example.test/send/1");
    expect(await turnOnPush("p-a")).toBe("unsupported_service");
    expect(browser.posts).toHaveLength(0);
    expect(browser.current).toBeNull();
  });
});

describe("the subscription never outlives the session (security M1)", () => {
  function heldBy(person: string | null) {
    browser.current = browser.subscription(
      "https://fcm.googleapis.com/fcm/send/held",
    );
    if (person)
      window.localStorage.setItem(
        OWNER_KEY,
        JSON.stringify({
          person,
          endpoint: "https://fcm.googleapis.com/fcm/send/held",
        }),
      );
  }

  it("another person signed in: the browser subscription is stopped", async () => {
    heldBy("p-a");
    await reconcilePush("p-b");
    expect(browser.current).toBeNull();
    expect(owner()).toBeNull();
  });

  it("nobody signed in: the browser subscription is stopped", async () => {
    heldBy("p-a");
    await reconcilePush(null);
    expect(browser.current).toBeNull();
  });

  it("the same person: kept", async () => {
    heldBy("p-a");
    await reconcilePush("p-a");
    expect(browser.current).not.toBeNull();
    expect(activeDeviceFor).not.toHaveBeenCalled();
  });

  it("no owner kept: adopted only when the server lists it as the person's", async () => {
    heldBy(null);
    activeDeviceFor.mockResolvedValue(true);
    await reconcilePush("p-a");
    expect(browser.current).not.toBeNull();
    expect(owner()?.person).toBe("p-a");

    window.localStorage.clear();
    activeDeviceFor.mockResolvedValue(false);
    await reconcilePush("p-b");
    expect(browser.current).toBeNull();
  });

  it("sign-out marks the row expired (keepalive) before stopping the subscription", async () => {
    heldBy("p-a");
    await releaseBrowserPush();
    expect(browser.posts).toEqual([
      {
        body: {
          action: "unsubscribe",
          endpoint: "https://fcm.googleapis.com/fcm/send/held",
        },
        keepalive: true,
      },
    ]);
    expect(browser.current).toBeNull();
    expect(owner()).toBeNull();
  });

  it("turn off: the row is marked expired and the browser stops, even when the server fails", async () => {
    heldBy("p-a");
    browser.answers = [503];
    expect(await turnOffPush()).toBe(false);
    expect(browser.posts[0].body.action).toBe("unsubscribe");
    expect(browser.current).toBeNull();
  });
});
