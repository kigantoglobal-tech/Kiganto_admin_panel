import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { notFound, redirect } from "next/navigation";
import { useActionState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionBanner } from "@/components/layout/ConnectionBanner";
import {
  answerOr,
  asMessage,
  keepTyped,
  SIGNED_OUT,
  UPDATED,
} from "./keep-typed";
import {
  ONCE,
  onceId,
  REPEAT,
  SAVED_BEFORE,
  SAVED_BEFORE_RULE,
  SENT,
  sentText,
} from "./once";

interface State {
  error?: string;
  values?: Record<string, string>;
  saved?: boolean;
}

const probe = vi.fn();
const online = vi.spyOn(navigator, "onLine", "get");
const signedIn = () => ({ type: "basic", ok: true }) as Response;
const signedOut = () => ({ type: "opaqueredirect", ok: false }) as Response;
const lost = () => Promise.reject(new TypeError("Failed to fetch"));

beforeEach(() => {
  online.mockReturnValue(true);
  probe.mockReset().mockImplementation(async () => signedIn());
  vi.stubGlobal("fetch", probe);
});
afterEach(cleanup);

/** The banner's own region: it is on the page before it says anything. */
function renderBanner() {
  const { container } = render(<ConnectionBanner />);
  const banner = container.firstElementChild as HTMLElement;
  expect(banner).toHaveAttribute("aria-live", "polite");
  return banner;
}

function form(entries: [string, string][]) {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

describe("keepTyped", () => {
  it("keeps the text on the page when no answer comes, and a later save works", async () => {
    const save = vi
      .fn<(previous: State, data: FormData) => Promise<State>>()
      .mockImplementationOnce(lost)
      .mockResolvedValueOnce({ saved: true });
    function Form() {
      const [state, action] = useActionState<State, FormData>(
        keepTyped(save),
        {},
      );
      return (
        <form action={action}>
          <textarea
            aria-label="Completed"
            name="completed"
            defaultValue={state.values?.completed ?? ""}
          />
          <button type="submit">Save</button>
          {state.error ? <p role="alert">{state.error}</p> : null}
          {state.saved ? <p role="status">Saved.</p> : null}
        </form>
      );
    }
    render(<Form />);
    fireEvent.change(screen.getByLabelText("Completed"), {
      target: { value: "Nine captions" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /may or may not have been saved\. Nothing you typed is lost\. Before you press again, look/,
    );
    expect(screen.getByLabelText("Completed")).toHaveValue("Nine captions");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Saved.");
    expect(save.mock.calls[1][1].get("completed")).toBe("Nine captions");
    // The server is told that the press before was never answered.
    expect(save.mock.calls[0][1].get(REPEAT)).toBeNull();
    expect(save.mock.calls[1][1].get(REPEAT)).toBe("yes");
  });

  it("gives boxes with one name back together", async () => {
    const answer = await keepTyped<State>(lost)(
      {},
      form([
        ["people", "a"],
        ["people", "b"],
        ["$ACTION_KEY", "k"],
      ]),
    );
    expect(answer.values).toEqual({ people: "a b", [REPEAT]: "yes" });
  });

  it("throws on what Next.js uses to move the page", async () => {
    const moves = [() => redirect("/login"), () => notFound()];
    for (const move of moves)
      await expect(
        keepTyped<State>(async () => move())({}, form([])),
      ).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_/) });
    expect(probe).not.toHaveBeenCalled();
  });

  it("sends one id until the save was answered, then another", async () => {
    const sent: (string | null)[] = [];
    const answers: (() => Promise<State>)[] = [
      lost,
      async () => ({ error: SAVED_BEFORE }),
      async () => ({ saved: true }),
      async () => ({ saved: true }),
    ];
    const action = keepTyped<State>(async (_, data) => {
      sent.push(data.get(ONCE) as string);
      const next = await answers[sent.length - 1]();
      return next.error
        ? { ...next, values: Object.fromEntries(data) as never }
        : next;
    }, "once");
    let state = await action({}, form([["amount", "5000"]]));
    expect(state.error).toMatch(/it is not saved twice/);
    // Changed or not: until the first press is settled it is the same record.
    state = await action(state, form([["amount", "6000"]]));
    expect(state.error).toBe(SAVED_BEFORE);
    // Now they know; what is changed after that is a new record.
    state = await action(state, form([["amount", "7000"]]));
    await action(state, form([["amount", "7000"]]));
    expect(sent[1]).toBe(sent[0]);
    expect(sent[2]).not.toBe(sent[0]);
    expect(sent[3]).not.toBe(sent[2]);
  });
});

describe("a third press without a change (F-2)", () => {
  it("is the same record, whatever the server made of the text", async () => {
    const ids: string[] = [];
    const seen: State[] = [];
    // The database has the row; the server gives the text back in its own way.
    const action = keepTyped<State>(async (previous, data) => {
      seen.push(previous);
      ids.push(String(data.get(ONCE)));
      if (ids.length === 1) return lost();
      return {
        error: SAVED_BEFORE,
        values: {
          [ONCE]: String(data.get(ONCE)),
          text: String(data.get("text")).replace(/\n/g, "\r\n"),
          people: String(data.getAll("people").at(-1)),
        },
      };
    }, "once");
    const typed = (text: string) =>
      form([
        ["text", text],
        ["people", "a"],
        ["people", "b"],
      ]);
    let state = await action({}, typed("One\nTwo"));
    state = await action(state, typed("One\nTwo"));
    state = await action(state, typed("One\nTwo"));
    state = await action(state, typed("One \r\nTwo  "));
    expect(new Set(ids).size).toBe(1);
    // One person fewer is a change.
    const fewer = form([
      ["text", "One\nTwo"],
      ["people", "a"],
    ]);
    await action(state, fewer);
    expect(new Set(ids).size).toBe(2);
    // What was sent before stays in the browser.
    expect(seen.some((previous) => previous.values?.[SENT])).toBe(false);
  });

  it("compares files by what they are", () => {
    const file = (text: string, name: string) => {
      const data = new FormData();
      data.set("file", new File([text], name, { lastModified: 1 }));
      return sentText(data);
    };
    expect(file("a", "x.pdf")).toBe(file("a", "x.pdf"));
    expect(file("a", "x.pdf")).not.toBe(file("ab", "x.pdf"));
    expect(file("a", "x.pdf")).not.toBe(file("a", "y.pdf"));
  });

  it("takes an empty field and a missing one for the same", () => {
    expect(sentText({ a: "1", b: "" })).toBe(sentText({ a: "1" }));
  });
});

describe("answerOr", () => {
  it("says that the server failed when it did answer", async () => {
    const error = Object.assign(new Error("hidden"), { digest: "123" });
    const answer = await answerOr(
      Promise.reject<{ ok: true }>(error) as Promise<
        { ok: true } | { ok: false; message: string }
      >,
      asMessage,
      "harmless",
    );
    expect(answer).toEqual({
      ok: false,
      message: expect.stringMatching(
        /^Something went wrong on the server, so this may or may not/,
      ),
    });
  });

  it("does not ask about the session without a connection", async () => {
    online.mockReturnValue(false);
    expect(await answerOr<string>(lost(), (text) => text)).toMatch(
      /may or may not have been saved/,
    );
    expect(probe).not.toHaveBeenCalled();
  });

  it("says that the app was updated", async () => {
    const { UnrecognizedActionError } =
      await import("next/dist/client/components/unrecognized-action-error");
    const old = Promise.reject<string>(new UnrecognizedActionError("gone"));
    expect(await answerOr(old, (text) => text)).toBe(UPDATED);
  });

  it("leads a signed-out person to sign in, and back", async () => {
    const banner = renderBanner();
    expect(banner).toBeEmptyDOMElement();
    probe.mockImplementation(async () => signedOut());
    expect(await answerOr<string>(lost(), (text) => text)).toBe(SIGNED_OUT);
    const link = await screen.findByRole("link", {
      name: "Sign in in a new tab",
    });
    expect(link).toHaveAttribute("href", "/login");
    expect(link).toHaveAttribute("target", "_blank");
    // They come back from the other tab.
    probe.mockImplementation(async () => signedIn());
    fireEvent.focus(window);
    await vi.waitFor(() => expect(banner).toBeEmptyDOMElement());
  });
});

describe("ConnectionBanner", () => {
  it("says when the connection goes and comes back, in a region that is always there", () => {
    const banner = renderBanner();
    expect(banner).toBeEmptyDOMElement();
    online.mockReturnValue(false);
    fireEvent(window, new Event("offline"));
    expect(banner).toHaveTextContent(/You are offline\. Nothing can be saved/);
    // It moves the page down; it does not lie over it.
    expect(banner.innerHTML).not.toMatch(/\b(fixed|absolute)\b/);
    online.mockReturnValue(true);
    fireEvent(window, new Event("online"));
    expect(banner).toBeEmptyDOMElement();
  });
});

describe("onceId", () => {
  const id = "0b9f2a34-5f0e-4a51-9a7c-0d6f1f2b3c4d";
  it("takes only an id", () => {
    expect(onceId({ [ONCE]: id })).toEqual({ id });
    expect(onceId({ [ONCE]: "x' or 1=1" })).toEqual({});
    expect(onceId({})).toEqual({});
  });
  it("knows the primary key from the other unique keys", () => {
    const words = (key: string) =>
      SAVED_BEFORE_RULE[0].test(
        `duplicate key value violates unique constraint "${key}"`,
      );
    expect(words("payments_pkey")).toBe(true);
    expect(words("invoices_number_key")).toBe(false);
  });
});
