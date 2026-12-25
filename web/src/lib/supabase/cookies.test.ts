// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authCookieOptions,
  isHttpsPage,
  isHttpsRequest,
  alwaysSecureCookies,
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

describe("alwaysSecureCookies", () => {
  const NO_GLOBAL = {};
  const LOCAL = { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" };

  it.each([
    ["Vercel production", { VERCEL: "1", VERCEL_ENV: "production" }],
    ["Vercel preview", { VERCEL: "1", VERCEL_ENV: "preview" }],
    ["Vercel with another VERCEL value", { VERCEL: "true" }],
    [
      "the Netlify production build",
      { NETLIFY: "true", CONTEXT: "production" },
    ],
    [
      "a Netlify deploy-preview build",
      { NETLIFY: "true", CONTEXT: "deploy-preview" },
    ],
    [
      "a Netlify branch-deploy build",
      { NETLIFY: "true", CONTEXT: "branch-deploy" },
    ],
    ["a Netlify function at run time", { SITE_ID: "x" }],
    ["both hosts' signals", { VERCEL: "1", SITE_ID: "x" }],
  ])("is true on %s (P1-T23, P1-T27)", (_label, env) => {
    expect(alwaysSecureCookies({ ...LOCAL, ...env }, NO_GLOBAL)).toBe(true);
  });

  // Security M-1: X-Forwarded-Proto is not trusted there to say http.
  it.each([
    ["an unknown host", {}],
    ["a container", { HOSTNAME: "3f2a9c1b7d44", PORT: "3000" }],
    ["a VPS", { HOME: "/root", NODE_ENV: "production" }],
  ])("is true on %s", (_label, env) => {
    expect(
      alwaysSecureCookies(
        {
          ...env,
          NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
        },
        NO_GLOBAL,
      ),
    ).toBe(true);
    expect(alwaysSecureCookies(env, NO_GLOBAL)).toBe(true);
  });

  it("is true in a Netlify edge function (the Netlify global)", () => {
    expect(alwaysSecureCookies(LOCAL, { Netlify: {} })).toBe(true);
  });

  it("is false locally", () => {
    expect(alwaysSecureCookies(LOCAL, NO_GLOBAL)).toBe(false);
    expect(
      alwaysSecureCookies({ ...LOCAL, VERCEL: "", SITE_ID: "" }, NO_GLOBAL),
    ).toBe(false);
  });

  it("reads process.env by default", () => {
    for (const name of ["VERCEL", "VERCEL_ENV", "NETLIFY", "CONTEXT"]) {
      vi.stubEnv(name, "");
    }
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", LOCAL.NEXT_PUBLIC_SUPABASE_URL);
    vi.stubEnv("SITE_ID", "x");
    expect(alwaysSecureCookies()).toBe(true);
    vi.stubEnv("SITE_ID", "");
    expect(alwaysSecureCookies()).toBe(false);
  });
});
