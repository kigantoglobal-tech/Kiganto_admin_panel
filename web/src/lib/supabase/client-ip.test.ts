// @vitest-environment node
import { describe, expect, it } from "vitest";
import { clientIpHeaders, hostClientIp, parseIp } from "./client-ip";

const NO_GLOBAL = {};
const VERCEL_PRODUCTION = { VERCEL: "1", VERCEL_ENV: "production" };
const VERCEL_PREVIEW = { VERCEL: "1", VERCEL_ENV: "preview" };
// A Netlify serverless function at run time has SITE_ID (no NETLIFY, no
// CONTEXT: those exist only during the build).
const NETLIFY_FUNCTION = { SITE_ID: "00000000-0000-4000-8000-000000000000" };
const NETLIFY_PRODUCTION_BUILD = { NETLIFY: "true", CONTEXT: "production" };
const NETLIFY_PREVIEW_BUILD = { NETLIFY: "true", CONTEXT: "deploy-preview" };
const NETLIFY_BRANCH_BUILD = { NETLIFY: "true", CONTEXT: "branch-deploy" };

/** Every header a visitor could send, plus both hosts' own headers. */
const ALL = {
  "x-vercel-forwarded-for": "203.0.113.7, 10.0.0.1",
  "x-nf-client-connection-ip": "203.0.113.8",
  "x-forwarded-for": "198.51.100.66",
  "x-real-ip": "198.51.100.67",
  "client-ip": "198.51.100.68",
};

const ip = (
  headers: Record<string, string>,
  env: Record<string, string>,
  caller: "server" | "proxy" = "server",
  runtime: unknown = NO_GLOBAL,
) => hostClientIp(new Headers(headers), env, caller, runtime);

describe("parseIp", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    [" 198.51.100.20 ", "198.51.100.20"],
    ["2001:DB8::1", "2001:db8::1"],
    ["::1", "::1"],
    ["::ffff:192.0.2.1", "::ffff:192.0.2.1"],
  ])("accepts %j", (value, expected) => {
    expect(parseIp(value)).toBe(expected);
  });

  it.each([
    [null],
    [undefined],
    [""],
    ["unknown"],
    ["256.1.1.1"],
    ["203.0.113.7:443"],
    ["[2001:db8::1]"],
    ["fe80::1%eth0"],
    ["203.0.113.7\r\nX-Evil: 1"],
    ["1.2.3.4, 5.6.7.8"],
    ["a".repeat(46)],
  ])("refuses %j", (value) => {
    expect(parseIp(value)).toBeNull();
  });
});

describe("hostClientIp on Vercel", () => {
  it.each([
    ["production", VERCEL_PRODUCTION],
    ["preview", VERCEL_PREVIEW],
  ])("%s: reads only x-vercel-forwarded-for, first entry", (_label, env) => {
    expect(ip(ALL, env)).toBe("203.0.113.7");
    expect(ip(ALL, env, "proxy")).toBe("203.0.113.7");
  });

  it("never falls back to a client-supplied X-Forwarded-For, X-Real-IP or Netlify header", () => {
    const forged: Record<string, string> = { ...ALL };
    delete forged["x-vercel-forwarded-for"];
    expect(ip(forged, VERCEL_PRODUCTION)).toBeNull();
    expect(ip(forged, VERCEL_PRODUCTION, "proxy")).toBeNull();
  });

  it('needs VERCEL to be exactly "1"', () => {
    expect(ip(ALL, { VERCEL: "true", VERCEL_ENV: "production" })).toBeNull();
    expect(ip(ALL, { VERCEL_ENV: "production" })).toBeNull();
  });

  it("drops a value that is not an address", () => {
    expect(
      ip({ "x-vercel-forwarded-for": "evil.example" }, VERCEL_PRODUCTION),
    ).toBeNull();
  });
});

describe("hostClientIp on Netlify", () => {
  it.each([
    ["a function at run time", NETLIFY_FUNCTION],
    ["the production build", NETLIFY_PRODUCTION_BUILD],
    ["a deploy-preview build", NETLIFY_PREVIEW_BUILD],
    ["a branch-deploy build", NETLIFY_BRANCH_BUILD],
  ])(
    "%s: the server client reads only x-nf-client-connection-ip",
    (_label, env) => {
      expect(ip(ALL, env)).toBe("203.0.113.8");
    },
  );

  it("never falls back to a client-supplied X-Forwarded-For, X-Real-IP, Client-IP or Vercel header", () => {
    const forged: Record<string, string> = { ...ALL };
    delete forged["x-nf-client-connection-ip"];
    expect(ip(forged, NETLIFY_FUNCTION)).toBeNull();
  });

  it("never trusts any header in the proxy (an edge function gets no Netlify headers)", () => {
    expect(ip(ALL, NETLIFY_FUNCTION, "proxy")).toBeNull();
    expect(ip(ALL, {}, "proxy", { Netlify: { env: {} } })).toBeNull();
  });

  it("takes one address only, never a list or a value with a port", () => {
    for (const value of [
      "203.0.113.8, 198.51.100.66",
      "203.0.113.8:443",
      "evil.example",
    ]) {
      expect(
        ip({ "x-nf-client-connection-ip": value }, NETLIFY_FUNCTION),
        value,
      ).toBeNull();
    }
    expect(
      ip({ "x-nf-client-connection-ip": "2001:DB8::8" }, NETLIFY_FUNCTION),
    ).toBe("2001:db8::8");
  });
});

describe("hostClientIp locally and when the host is unclear", () => {
  it("forwards nothing locally, even when both hosts' headers are sent", () => {
    expect(ip(ALL, {})).toBeNull();
    expect(ip(ALL, {}, "proxy")).toBeNull();
  });

  it("forwards nothing when both hosts' signals are present", () => {
    expect(ip(ALL, { ...VERCEL_PRODUCTION, ...NETLIFY_FUNCTION })).toBeNull();
    expect(ip(ALL, VERCEL_PRODUCTION, "server", { Netlify: {} })).toBeNull();
  });
});

describe("clientIpHeaders", () => {
  it("is X-Forwarded-For with the visitor's address as the host saw it", () => {
    expect(clientIpHeaders(new Headers(ALL), VERCEL_PRODUCTION)).toEqual({
      "X-Forwarded-For": "203.0.113.7",
    });
    expect(clientIpHeaders(new Headers(ALL), NETLIFY_FUNCTION)).toEqual({
      "X-Forwarded-For": "203.0.113.8",
    });
  });

  it("is empty locally, in the proxy on Netlify, or without a usable address", () => {
    expect(clientIpHeaders(new Headers(ALL), {})).toEqual({});
    expect(
      clientIpHeaders(new Headers(ALL), NETLIFY_FUNCTION, "proxy"),
    ).toEqual({});
    expect(clientIpHeaders(new Headers(), VERCEL_PRODUCTION)).toEqual({});
    expect(clientIpHeaders(new Headers(), NETLIFY_FUNCTION)).toEqual({});
  });
});
