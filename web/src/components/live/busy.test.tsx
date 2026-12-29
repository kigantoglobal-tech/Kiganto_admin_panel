import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Hands, watchHands } from "./busy";

let hands: Hands;
beforeEach(() => {
  hands = watchHands(() => document.getElementById("main"));
});
afterEach(() => {
  hands.stop();
  cleanup();
});

function Controlled() {
  const [text, setText] = useState("");
  return (
    <form aria-label="Note" onSubmit={(e) => e.preventDefault()}>
      <input
        aria-label="Note text"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </form>
  );
}

function page() {
  render(
    <>
      <main id="main">
        <form action="/tasks" method="get">
          <input aria-label="Search" name="q" defaultValue="" />
        </form>
        <form aria-label="Issue">
          <textarea aria-label="Text" defaultValue="as saved" />
          <select aria-label="Severity" defaultValue="low">
            <option value="low">Low</option>
            <option value="high">High</option>
          </select>
          <input type="checkbox" aria-label="Done" defaultChecked />
        </form>
        <Controlled />
      </main>
      <form aria-label="Chat">
        <input aria-label="Message" />
      </form>
    </>,
  );
}
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("whether somebody has something in their hands", () => {
  it("no: a page nobody touched", () => {
    page();
    expect(hands.busy()).toBe(false);
  });

  it("no: text on a page that Next keeps hidden; yes again when it is shown", () => {
    page();
    fireEvent.focusIn(screen.getByLabelText("Note text"));
    type("Note text", "half a sentence");
    type("Text", "half a sentence");
    expect(hands.busy()).toBe(true);
    const forms = [
      screen.getByLabelText("Note"),
      screen.getByLabelText("Issue"),
    ];
    const shown = (now: boolean) =>
      forms.forEach((form) =>
        Object.assign(form, { checkVisibility: () => now }),
      );
    shown(false);
    hands.forget();
    expect(hands.busy()).toBe(false);
    shown(true);
    type("Text", "as saved");
    expect(hands.busy()).toBe(true);
  });

  it("yes: text, a choice or a tick that is not saved; no longer when it is as it was", () => {
    page();
    type("Text", "half a sen");
    expect(hands.busy()).toBe(true);
    // Sent, and the page put the saved text into the field.
    screen.getByLabelText<HTMLTextAreaElement>("Text").defaultValue =
      "half a sen";
    fireEvent.submit(screen.getByRole("form", { name: "Issue" }));
    expect(hands.busy()).toBe(false);
    fireEvent.click(screen.getByLabelText("Done"));
    hands.forget();
    expect(hands.busy()).toBe(true);
  });

  it("yes: a field that React keeps, until it is sent", () => {
    page();
    type("Note text", "x");
    expect(hands.busy()).toBe(true);
    fireEvent.submit(screen.getByRole("form", { name: "Note" }));
    expect(hands.busy()).toBe(false);
  });

  it("no longer: a field that is again what it was; still: one whose save failed", () => {
    page();
    fireEvent.focusIn(screen.getByLabelText("Note text"));
    type("Note text", "x");
    expect(hands.busy()).toBe(true);
    type("Note text", "");
    expect(hands.busy()).toBe(false);
    type("Note text", "y");
    const form = screen.getByRole("form", { name: "Note" });
    fireEvent.submit(form);
    const error = document.createElement("p");
    error.setAttribute("role", "alert");
    error.textContent = "It could not be saved.";
    form.append(error);
    expect(hands.busy()).toBe(true);
  });

  it("no: a filter, or a chat beside the page, which a read does not touch", () => {
    page();
    type("Search", "website");
    type("Message", "hello");
    expect(hands.busy()).toBe(false);
  });

  it("yes: an open window or menu, which may hang on a row that goes away", () => {
    page();
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.append(menu);
    expect(hands.busy()).toBe(true);
    menu.remove();
    expect(hands.busy()).toBe(false);
  });
});
