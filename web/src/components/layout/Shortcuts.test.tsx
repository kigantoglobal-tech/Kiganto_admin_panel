import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/lib/enums";
import { navForRole } from "@/lib/nav";
import { SHORTCUTS_STORAGE_KEY } from "@/lib/shortcuts";
import { Shortcuts } from "./Shortcuts";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeEach(() => {
  push.mockReset();
  window.localStorage.clear();
});
afterEach(cleanup);

const opened = vi.fn();
function Page({ role = "employee" }: { role?: AppRole }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <main id="main">
        <button type="button" data-page-remarks onClick={() => opened("page")}>
          Remarks on this page
        </button>
        <label>
          Search <input />
        </label>
        <table>
          <tbody>
            <tr>
              <td>
                <a href="#one">KG-1</a>
                <button
                  type="button"
                  data-badge="task|1||"
                  onClick={() => opened("row")}
                >
                  Badge
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </main>
      <Shortcuts
        entries={navForRole(role)}
        role={role}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
const press = (key: string, init: KeyboardEventInit = {}, at?: Element) =>
  fireEvent.keyDown(at ?? document.body, { key, ...init });

describe("the shortcuts of docs/09 §3", () => {
  it("G then a letter opens a page, only when they follow each other", () => {
    render(<Page />);
    press("h");
    expect(push).not.toHaveBeenCalled();
    for (const [key, href] of [
      ["i", "/inbox"],
      ["h", "/"],
      ["b", "/brands"],
    ]) {
      press("g");
      press(key);
      expect(push).toHaveBeenLastCalledWith(href);
    }
    push.mockClear();
    press("g");
    press("x");
    press("i");
    expect(push).not.toHaveBeenCalled();
  });

  it("G B opens nothing for a role without Brands", () => {
    render(<Page role="hr" />);
    press("g");
    press("b");
    expect(push).not.toHaveBeenCalled();
  });

  it("N opens a new task, for who files tasks", () => {
    const { unmount } = render(<Page />);
    press("n");
    expect(push).toHaveBeenCalledExactlyOnceWith("/tasks/new");
    unmount();
    push.mockClear();
    render(<Page role="hr" />);
    press("n");
    expect(push).not.toHaveBeenCalled();
  });

  it("C opens the remarks of the row in focus, else of the page", () => {
    render(<Page />);
    press("c");
    expect(opened).toHaveBeenLastCalledWith("page");
    screen.getByRole("link", { name: "KG-1" }).focus();
    press("c", {}, document.activeElement!);
    expect(opened).toHaveBeenLastCalledWith("row");
  });

  it("never fires while typing, with Ctrl, Alt or Meta, or held down", () => {
    render(<Page />);
    press("n", {}, screen.getByRole("textbox"));
    press("n", { ctrlKey: true });
    press("n", { altKey: true });
    press("n", { metaKey: true });
    press("n", { repeat: true });
    expect(push).not.toHaveBeenCalled();
  });

  it("? lists them, and nothing fires while that window is open", async () => {
    render(<Page />);
    press("?", { shiftKey: true });
    const window = await screen.findByRole("dialog", {
      name: "Keyboard shortcuts",
    });
    expect(window).toHaveTextContent("Go to Inbox");
    expect(window).toHaveTextContent("New task");
    press("n");
    expect(push).not.toHaveBeenCalled();
  });

  it("the switch turns them off on this device (WCAG 2.1.4)", async () => {
    render(<Page />);
    press("?");
    fireEvent.click(
      await screen.findByRole("checkbox", { name: /one-letter shortcuts/ }),
    );
    expect(window.localStorage.getItem(SHORTCUTS_STORAGE_KEY)).toBe("off");
    cleanup();
    render(<Page />);
    press("n");
    press("?");
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
