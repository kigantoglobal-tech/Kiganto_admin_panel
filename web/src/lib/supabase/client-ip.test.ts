// @vitest-environment node
import { describe, expect, it } from "vitest";
import { clientIpHeaders, parseIp, vercelClientIp } from "./client-ip";

const ON_VERCEL = { VERCEL: "1" };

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

describe("vercelClientIp", () => {
  it("reads only x-vercel-forwarded-for, first entry, on Vercel", () => {
    const headers = new Headers({
      "x-vercel-forwarded-for": "203.0.113.7, 10.0.0.1",
      "x-forwarded-for": "198.51.100.66",
    });
    expect(vercelClientIp(headers, ON_VERCEL)).toBe("203.0.113.7");
  });

  it("never falls back to a client-supplied X-Forwarded-For or X-Real-IP", () => {
    const headers = new Headers({
      "x-forwarded-for": "198.51.100.66",
      "x-real-ip": "198.51.100.67",
    });
    expect(vercelClientIp(headers, ON_VERCEL)).toBeNull();
  });

  it("forwards nothing off Vercel, even when the Vercel header is sent", () => {
    const headers = new Headers({ "x-vercel-forwarded-for": "203.0.113.7" });
    expect(vercelClientIp(headers, {})).toBeNull();
    expect(vercelClientIp(headers, { VERCEL: "true" })).toBeNull();
  });

  it("drops a value that is not an address", () => {
    const headers = new Headers({ "x-vercel-forwarded-for": "evil.example" });
    expect(vercelClientIp(headers, ON_VERCEL)).toBeNull();
  });
});

describe("clientIpHeaders", () => {
  it("is X-Forwarded-For with the visitor's address on Vercel", () => {
    const headers = new Headers({ "x-vercel-forwarded-for": "203.0.113.7" });
    expect(clientIpHeaders(headers, ON_VERCEL)).toEqual({
      "X-Forwarded-For": "203.0.113.7",
    });
  });

  it("is empty off Vercel or without a usable address", () => {
    expect(
      clientIpHeaders(new Headers({ "x-forwarded-for": "1.2.3.4" }), {}),
    ).toEqual({});
    expect(clientIpHeaders(new Headers(), ON_VERCEL)).toEqual({});
  });
});
