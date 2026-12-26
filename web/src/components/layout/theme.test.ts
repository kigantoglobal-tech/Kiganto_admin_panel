import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { THEME_SCRIPT } from "./theme";
import { stubMatchMedia } from "./testing";

const html = document.documentElement;

function runScript() {
  // The browser runs the same string from <head>; here jsdom does.
  new Function(THEME_SCRIPT)();
}

beforeEach(() => {
  html.className = "";
  html.removeAttribute("data-sidebar");
  window.localStorage.clear();
});
afterEach(() => {
  window.localStorage.clear();
});

describe("THEME_SCRIPT", () => {
  it("follows the system when nothing is saved", () => {
    stubMatchMedia(true);
    runScript();
    expect(html).toHaveClass("dark");
    stubMatchMedia(false);
    runScript();
    expect(html).not.toHaveClass("dark");
  });

  it("uses the saved choice over the system", () => {
    stubMatchMedia(true);
    window.localStorage.setItem("kos-theme", "light");
    runScript();
    expect(html).not.toHaveClass("dark");
    stubMatchMedia(false);
    window.localStorage.setItem("kos-theme", "dark");
    runScript();
    expect(html).toHaveClass("dark");
  });

  it("ignores a saved value that is not a theme", () => {
    stubMatchMedia(false);
    window.localStorage.setItem("kos-theme", "<img src=x onerror=alert(1)>");
    runScript();
    expect(html.className).toBe("");
  });

  it("restores the folded sidebar", () => {
    stubMatchMedia(false);
    window.localStorage.setItem("kos-sidebar", "collapsed");
    runScript();
    expect(html).toHaveAttribute("data-sidebar", "collapsed");
  });

  it("never throws, even when storage is blocked", () => {
    const original = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });
    try {
      expect(runScript).not.toThrow();
    } finally {
      if (original) Object.defineProperty(window, "localStorage", original);
    }
  });

  it("is one fixed string that reads only localStorage and matchMedia (CSP hash, P5-T01)", () => {
    expect(THEME_SCRIPT).not.toMatch(/\$\{|`|<|>/);
    const globals = THEME_SCRIPT.match(
      /\b(document|window|localStorage|matchMedia|fetch|cookie|location|eval|Function|XMLHttpRequest|innerHTML|import)\b/g,
    );
    expect(new Set(globals)).toEqual(
      new Set(["document", "localStorage", "window", "matchMedia"]),
    );
    expect(THEME_SCRIPT.startsWith("(function(){try{")).toBe(true);
    expect(THEME_SCRIPT.endsWith("}catch(e){}})()")).toBe(true);
    // The value P5-T01 puts in script-src. A change here means a CSP change too.
    const hash = createHash("sha256")
      .update(THEME_SCRIPT, "utf8")
      .digest("base64");
    expect(`sha256-${hash}`).toMatchInlineSnapshot(
      `"sha256-MCV0iKKeyOd3zdfskhxcOmU0a+pQ4Ia2q+8m8YHpgfE="`,
    );
  });
});
