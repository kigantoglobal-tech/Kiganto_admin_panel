// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authCookieOptions,
  isHttpsPage,
  isHttpsRequest,
  onVercel,
} from "./cookies";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("authCookieOptions", () => {
  it("marks the cookies Secure when the site is served over https", () => {
    expect(authCookieOptions({ https: true })).toEqual({
      path: "/",
      sameSite: "lax",
      secure: true,
    });
  });

  it("leaves Secure off on local http, so 127.0.0.1 keeps working", () => {
    expect(authCookieOptions({ https: false })).toEqual({
      path: "/",
      sameSite: "lax",
      secure: false,
    });
  });

  it("never sets httpOnly, because the browser client reads the cookie", () => {
    expect(authCookieOptions({ https: true })).not.toHaveProperty("httpOnly");
    expect(authCookieOptions({ https: false })).not.toHaveProperty("httpOnly");
  });
});

describe("isHttpsRequest", () => {
  const headers = (init: Record<string, string> = {}) => new Headers(init);

  it.each([
    ["Vercel's X-Forwarded-Proto: https", { "x-forwarded-proto": "https" }],
    [
      "a proxy chain that includes https",
      { "x-forwarded-proto": "https, http" },
    ],
    ["upper case", { "x-forwarded-proto": "HTTPS" }],
  ])("is true for %s", (_label, init) => {
    expect(isHttpsRequest(headers(init), "http://localhost:3000/")).toBe(true);
  });

  it("is true for an https request URL without the header", () => {
    expect(isHttpsRequest(headers(), "https://os.example.test/inbox")).toBe(
      true,
    );
  });

  it.each([
    ["X-Forwarded-Proto: http", { "x-forwarded-proto": "http" }, undefined],
    ["an http URL and no header", {}, "http://127.0.0.1:3000/"],
    ["no header and no URL", {}, undefined],
    ["a malformed URL", {}, "not a url"],
  ])("is false for %s", (_label, init, url) => {
    expect(isHttpsRequest(headers(init), url)).toBe(false);
  });
});

describe("isHttpsPage", () => {
  it("is false outside a browser", () => {
    expect(isHttpsPage()).toBe(false);
  });

  it("is true on an https page", () => {
    vi.stubGlobal("window", { location: { protocol: "https:" } });
    expect(isHttpsPage()).toBe(true);
  });

  it("is false on an http page", () => {
    vi.stubGlobal("window", { location: { protocol: "http:" } });
    expect(isHttpsPage()).toBe(false);
  });
});

describe("onVercel", () => {
  it('is true only when VERCEL is exactly "1"', () => {
    expect(onVercel({ VERCEL: "1" })).toBe(true);
    expect(onVercel({})).toBe(false);
    expect(onVercel({ VERCEL: "" })).toBe(false);
    expect(onVercel({ VERCEL: "true" })).toBe(false);
  });

  it("reads process.env by default", () => {
    vi.stubEnv("VERCEL", "1");
    expect(onVercel()).toBe(true);
    vi.stubEnv("VERCEL", "");
    expect(onVercel()).toBe(false);
  });
});
