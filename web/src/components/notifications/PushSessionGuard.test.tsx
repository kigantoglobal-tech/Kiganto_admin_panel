import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = {
  hasKnownSubscription: vi.fn(() => false),
  reconcilePush: vi.fn(async () => {}),
  releaseBrowserPush: vi.fn(async () => {}),
};
let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("./push", () => push);

const { PushSessionGuard } = await import("./PushSessionGuard");

function signOutForm() {
  const form = document.createElement("form");
  form.setAttribute("action", "/auth/signout");
  form.setAttribute("method", "post");
  form.submit = vi.fn();
  document.body.appendChild(form);
  return form;
}

beforeEach(() => {
  pathname = "/";
  for (const f of Object.values(push)) f.mockClear();
  push.hasKnownSubscription.mockReturnValue(false);
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("PushSessionGuard (security M1)", () => {
  it("on the sign-in page, drops a subscription left by anyone (nobody is signed in)", () => {
    pathname = "/login";
    render(<PushSessionGuard />);
    expect(push.reconcilePush).toHaveBeenCalledWith(null);
  });

  it("elsewhere, leaves it to the signed-in shell", () => {
    render(<PushSessionGuard />);
    expect(push.reconcilePush).not.toHaveBeenCalled();
  });

  it("any Sign out form: the row is expired first, then the form is sent", async () => {
    push.hasKnownSubscription.mockReturnValue(true);
    render(<PushSessionGuard />);
    const form = signOutForm();
    const event = new Event("submit", { bubbles: true, cancelable: true });
    form.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(push.releaseBrowserPush).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(form.submit).toHaveBeenCalledTimes(1));
  });

  it("with no subscription, sign-out is not held up", () => {
    render(<PushSessionGuard />);
    const form = signOutForm();
    const event = new Event("submit", { bubbles: true, cancelable: true });
    form.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(push.releaseBrowserPush).not.toHaveBeenCalled();
  });

  it("sends the form anyway when the release hangs", async () => {
    vi.useFakeTimers();
    push.hasKnownSubscription.mockReturnValue(true);
    push.releaseBrowserPush.mockReturnValueOnce(new Promise(() => {}));
    render(<PushSessionGuard />);
    const form = signOutForm();
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await vi.advanceTimersByTimeAsync(2100);
    expect(form.submit).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
