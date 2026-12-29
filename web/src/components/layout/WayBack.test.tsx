import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A small history of its own, with the two parts of the Navigation API that are used. */
class History extends EventTarget {
  entries_ = [{ key: "k0", url: "/" }];
  at = 0;
  stoppable = true;
  get currentEntry() {
    return this.entry(this.at);
  }
  entry(index: number) {
    const { key, url } = this.entries_[index];
    return { key, index, url: new URL(url, window.location.origin).href };
  }
  entries = () => this.entries_.map((_, index) => this.entry(index));
  push(url: string) {
    this.entries_ = [
      ...this.entries_.slice(0, this.at + 1),
      { key: `k${this.at + 1}-${url}`, url },
    ];
    this.at += 1;
    window.history.replaceState(null, "", url);
  }
  /** What the browser does for Back: false when the page stopped it. */
  go(by: number): boolean {
    const event = new Event("navigate", { cancelable: this.stoppable });
    Object.assign(event, { navigationType: "traverse" });
    if (!this.dispatchEvent(event)) return false;
    this.at += by;
    window.history.replaceState(null, "", this.entries_[this.at].url);
    return true;
  }
}

const app = vi.hoisted(() => ({ path: "/", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => app.path,
  useSearchParams: () => new URLSearchParams(app.search),
}));

let nav: History;
let scrolled: number;
type Parts = typeof import("./WayBack") &
  typeof import("./BackLink") &
  typeof import("@/lib/places");
let parts: Parts;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  nav = new History();
  scrolled = 0;
  Object.defineProperty(window, "navigation", {
    value: nav,
    configurable: true,
  });
  Object.defineProperty(window, "scrollY", {
    get: () => scrolled,
    configurable: true,
  });
  window.scrollTo = vi.fn((to: ScrollToOptions) => {
    scrolled = to.top ?? 0;
  }) as never;
  // Every link stands 1000 px down the page.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ top: 1000 - scrolled }) as DOMRect,
  );
  parts = {
    ...(await import("@/lib/places")),
    ...(await import("./WayBack")),
    ...(await import("./BackLink")),
  } as Parts;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(window, "navigation");
});

function Panel() {
  const { WayBack, BackLink, CancelLink } = parts;
  const list = app.path === "/brands";
  return (
    <>
      <main id="main">
        {list ? (
          <>
            {["aurum", "bloom"].map((slug) => (
              <a key={slug} href={`/brands/${slug}`}>
                {slug}
              </a>
            ))}
          </>
        ) : (
          <>
            <BackLink href="/brands">Back to brands</BackLink>
            <CancelLink href="/brands">Cancel</CancelLink>
          </>
        )}
      </main>
      <WayBack />
    </>
  );
}
let view: ReturnType<typeof render>;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function show() {
  const [path, search = ""] = nav.entries_[nav.at].url.split("?");
  Object.assign(app, { path, search });
  if (view) view.rerender(<Panel />);
  await wait(2_000);
}
async function start(url: string) {
  nav.entries_ = [{ key: "k0", url }];
  window.history.replaceState(null, "", url);
  const [path, search = ""] = url.split("?");
  Object.assign(app, { path, search });
  view = render(<Panel />);
  await wait(2_000);
}
async function scrollTo(y: number) {
  scrolled = y;
  fireEvent.scroll(window);
  await wait(50);
}
async function openBloom() {
  // The page itself would open: that is Next's part, and nav.push stands for it.
  const link = screen.getByRole("link", { name: "bloom" });
  link.addEventListener("click", (event) => event.preventDefault());
  fireEvent.click(link);
  nav.push("/brands/bloom");
  await show();
}

describe("WayBack", () => {
  it("opens a new page at its top, and puts Back on the row somebody came from", async () => {
    await start("/brands?view=mine");
    await scrollTo(900);
    await openBloom();
    expect(scrolled).toBe(0);
    expect(nav.go(-1)).toBe(true);
    await show();
    expect(scrolled).toBe(900);
    expect(screen.getByRole("link", { name: "bloom" })).toHaveFocus();
  });

  it("does not take the page out of the hands of somebody who scrolls", async () => {
    await start("/brands");
    await scrollTo(900);
    await openBloom();
    nav.go(-1);
    const [path] = nav.entries_[nav.at].url.split("?");
    Object.assign(app, { path, search: "" });
    view.rerender(<Panel />);
    fireEvent.wheel(window);
    scrolled = 300;
    await wait(2_000);
    expect(scrolled).toBe(300);
  });

  it("says that Back brought a copy from before, until the page was read", async () => {
    await start("/brands");
    act(() => parts.noteRead());
    const read = Date.now() - 0;
    await openBloom();
    expect(parts.copyReadAt()).toBeNull();
    nav.go(-1);
    await show();
    expect(parts.copyReadAt()).toBe(read);
    act(() => parts.noteRead());
    expect(parts.copyReadAt()).toBeNull();
  });

  it("closes an open window on Back and stays on the page", async () => {
    await start("/brands");
    await openBloom();
    const open = document.createElement("div");
    open.setAttribute("role", "dialog");
    const keys: string[] = [];
    open.addEventListener("keydown", (event) => {
      keys.push(event.key);
      open.remove();
    });
    document.body.append(open);
    expect(nav.go(-1)).toBe(false);
    expect(keys).toEqual(["Escape"]);
    expect(nav.go(-1)).toBe(true);
  });

  it("closes the window with the page when the browser does not let itself be stopped", async () => {
    await start("/brands");
    await openBloom();
    const open = document.createElement("div");
    open.setAttribute("role", "dialog");
    open.addEventListener("keydown", () => open.remove());
    document.body.append(open);
    nav.stoppable = false;
    expect(nav.go(-1)).toBe(true);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(open.isConnected).toBe(false);
  });

  it("leaves a window that is in the address to the address", async () => {
    await start("/brands");
    await openBloom();
    const open = document.createElement("div");
    open.setAttribute("role", "dialog");
    open.setAttribute("data-in-address", "");
    document.body.append(open);
    expect(nav.go(-1)).toBe(true);
    open.remove();
  });

  it("keeps the places over a reload, and forgets them with the sign-out", async () => {
    await start("/brands");
    await scrollTo(400);
    window.dispatchEvent(new Event("pagehide"));
    expect(sessionStorage.getItem("kiganto.places")).toContain('"y":400');
    parts.forgetPlaces();
    window.dispatchEvent(new Event("pagehide"));
    expect(sessionStorage.getItem("kiganto.places")).toBeNull();
  });
});

describe("BackLink", () => {
  it("leads to the list as it was left, without what was open for once", async () => {
    await start("/brands?view=mine&sort=-due&alert=1&add=1");
    await openBloom();
    expect(
      screen.getByRole("link", { name: "Back to brands" }),
    ).toHaveAttribute("href", "/brands?view=mine&sort=-due");
  });

  it("is the browser's Back when the list is the page before", async () => {
    const back = vi.spyOn(window.history, "back").mockReturnValue();
    await start("/brands?view=mine");
    await openBloom();
    expect(
      fireEvent.click(screen.getByRole("link", { name: "Back to brands" })),
    ).toBe(false);
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("puts the list opened anew where it was left", async () => {
    await start("/brands?view=mine");
    await scrollTo(700);
    await openBloom();
    nav.push("/brands/bloom?tab=history");
    await show();
    const link = screen.getByRole("link", { name: "Back to brands" });
    link.addEventListener("click", (event) => event.preventDefault());
    // What the press asks for, and then Next opening the page.
    act(() => parts.wantPlaceOf("/brands?view=mine"));
    nav.push("/brands?view=mine");
    await show();
    expect(scrolled).toBe(700);
    expect(screen.getByRole("link", { name: "bloom" })).toHaveFocus();
  });

  it("only knows the tab it names", async () => {
    await start("/agency/seo?tab=keywords&sort=place");
    expect(parts.leftAddress("/agency/seo?tab=keywords", true)).toBe(
      "/agency/seo?tab=keywords&sort=place",
    );
    expect(parts.leftAddress("/agency/seo", true)).toBe("/agency/seo");
    expect(parts.leftAddress("/agency/seo", false)).toBe(
      "/agency/seo?tab=keywords&sort=place",
    );
  });
});

describe("CancelLink", () => {
  it("goes back to where the form was opened, and by its address from outside", async () => {
    const back = vi.spyOn(window.history, "back").mockReturnValue();
    await start("/brands/new");
    const cancel = () => screen.getByRole("link", { name: "Cancel" });
    cancel().addEventListener("click", (event) => event.preventDefault(), {
      once: true,
    });
    fireEvent.click(cancel());
    expect(back).not.toHaveBeenCalled();
    nav.push("/tasks/new");
    await show();
    fireEvent.click(cancel());
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });
});
