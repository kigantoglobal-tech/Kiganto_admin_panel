// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { appOrigin, checkSameOrigin } from "./same-origin";

const APP = "http://127.0.0.1:3000";

/**
 * A POST as Next.js hands it to a route handler on local http: Next sets
 * X-Forwarded-Host and X-Forwarded-Proto itself, and NextRequest reports
 * 127.0.0.1 as localhost in request.url.
 */
function post(headers: Record<string, string>, url = `${APP}/auth/signout`) {
  return new NextRequest(url, {
    method: "POST",
    headers: {
      host: "127.0.0.1:3000",
      "x-forwarded-host": "127.0.0.1:3000",
      "x-forwarded-proto": "http",
      ...headers,
    },
  });
}

describe("checkSameOrigin", () => {
  it("allows the app's own sign-out form (Origin and Sec-Fetch-Site)", () => {
    expect(
      checkSameOrigin(post({ origin: APP, "sec-fetch-site": "same-origin" })),
    ).toEqual({ allowed: true });
  });

  it("allows the app's own origin from a browser without Sec-Fetch-Site", () => {
    expect(checkSameOrigin(post({ origin: APP }))).toEqual({ allowed: true });
  });

  it("allows a missing Origin when Sec-Fetch-Site says same-origin", () => {
    expect(checkSameOrigin(post({ "sec-fetch-site": "same-origin" }))).toEqual({
      allowed: true,
    });
  });

  it("allows Origin: null when Sec-Fetch-Site says same-origin", () => {
    expect(
      checkSameOrigin(
        post({ origin: "null", "sec-fetch-site": "same-origin" }),
      ),
    ).toEqual({ allowed: true });
  });

  it.each([
    ["another site", "https://evil.example"],
    ["another port on the same host", "http://127.0.0.1:3999"],
    ["https on the same host", "https://127.0.0.1:3000"],
    ["localhost instead of 127.0.0.1", "http://localhost:3000"],
    ["the origin with a path", `${APP}/x`],
  ])("refuses an Origin from %s", (_label, origin) => {
    expect(checkSameOrigin(post({ origin }))).toEqual({
      allowed: false,
      reason: "foreign-origin",
    });
  });

  it.each(["cross-site", "same-site", "Cross-Site"])(
    "refuses Sec-Fetch-Site: %s, even with the app's Origin",
    (site) => {
      expect(
        checkSameOrigin(post({ origin: APP, "sec-fetch-site": site })),
      ).toEqual({ allowed: false, reason: "cross-site" });
    },
  );

  it.each([
    ["no Origin and no Sec-Fetch-Site", {}],
    ["no Origin and Sec-Fetch-Site: none", { "sec-fetch-site": "none" }],
    ["Origin: null and no Sec-Fetch-Site", { origin: "null" }],
  ])("refuses %s", (_label, headers) => {
    expect(checkSameOrigin(post(headers))).toEqual({
      allowed: false,
      reason: "no-origin",
    });
  });

  it("refuses when the app's host is unknown", () => {
    const request = new NextRequest(`${APP}/auth/signout`, {
      method: "POST",
      headers: { origin: APP },
    });
    request.headers.delete("host");
    expect(checkSameOrigin(request).allowed).toBe(false);
  });
});

describe("appOrigin", () => {
  it("uses the Host the browser used, not NextRequest's localhost", () => {
    const request = post({});
    expect(request.nextUrl.hostname).toBe("localhost");
    expect(appOrigin(request)).toBe(APP);
  });

  it("uses the forwarded host and scheme where the web host sets them", () => {
    const request = new NextRequest("http://internal:3000/auth/signout", {
      method: "POST",
      headers: {
        host: "internal:3000",
        "x-forwarded-host": "os.example.test",
        "x-forwarded-proto": "https",
      },
    });
    expect(appOrigin(request)).toBe("https://os.example.test");
  });

  it("drops the default port and lower-cases the host", () => {
    const request = new NextRequest("https://os.example.test/auth/signout", {
      method: "POST",
      headers: { host: "OS.Example.Test:443" },
    });
    expect(appOrigin(request)).toBe("https://os.example.test");
  });

  it.each(["evil.example/path", "user@evil.example"])(
    "rejects a Host that is not a plain host (%s)",
    (host) => {
      const request = new NextRequest(`${APP}/auth/signout`, {
        method: "POST",
        headers: { host },
      });
      expect(appOrigin(request)).toBeNull();
    },
  );
});
