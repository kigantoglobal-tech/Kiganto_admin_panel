import { describe, expect, it } from "vitest";
import {
  callbackUrl,
  decideRoute,
  isPublicPath,
  isTestSignInPath,
  loginPath,
  parseLoginError,
  safeNextPath,
} from "./routes";

describe("isPublicPath", () => {
  it.each([
    "/login",
    "/login/test",
    "/auth/callback",
    "/auth/signout",
    "/_next/static/chunks/main.js",
    "/_next/image",
    "/favicon.ico",
    "/robots.txt",
    "/manifest.webmanifest",
    "/sw.js",
    "/icons/icon-192.png",
    "/logo.svg",
    "/apple-touch-icon.png",
  ])("lets %s through without a session", (pathname) => {
    expect(isPublicPath(pathname)).toBe(true);
  });

  it.each([
    "/",
    "/inbox",
    "/brands/demo-foods",
    "/loginx",
    "/login-help",
    "/authx",
    "/brands/login",
    "/LOGIN",
    "/login%2F..%2Fbrands",
    "/no-access",
    // The same as the proxy matcher: exact file names, and image names only
    // at the top level of public/ or public/icons/.
    "/brands/acme.png",
    "/x/y.svg",
    "/icons/admin",
    "/icons/sub/icon.png",
    "/favicon.ico/x",
    "/robots.txt.bak",
    "/sw.jsx",
    "/sitemap.xml/x",
    "/manifest.webmanifestX",
  ])("needs a session for %s", (pathname) => {
    expect(isPublicPath(pathname)).toBe(false);
  });
});

describe("isTestSignInPath", () => {
  it.each(["/login/test", "/login/test/", "/login/test/anything"])(
    "is true for %s",
    (pathname) => {
      expect(isTestSignInPath(pathname)).toBe(true);
    },
  );

  // Next.js routes match the path as sent: /login/%74est and /LOGIN/TEST are
  // not the test sign-in page (they are a 404 and a sign-in redirect).
  it.each([
    "/login",
    "/login/",
    "/login/tests",
    "/login/testx",
    "/login/%74est",
    "/LOGIN/TEST",
    "/auth/login/test",
    "/brands/login/test",
  ])("is false for %s", (pathname) => {
    expect(isTestSignInPath(pathname)).toBe(false);
  });
});

describe("safeNextPath", () => {
  it.each([
    [
      "/brands/demo-foods?tab=ads&thread=42",
      "/brands/demo-foods?tab=ads&thread=42",
    ],
    ["/sales/OPP-12?alert=7", "/sales/OPP-12?alert=7"],
    ["/kpis/roas#tile", "/kpis/roas#tile"],
    ["/brands/../people", "/people"],
    ["/", "/"],
  ])("keeps the same-origin path %s", (raw, expected) => {
    expect(safeNextPath(raw)).toBe(expected);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["an empty string", ""],
    ["a relative path", "brands"],
    ["an absolute URL", "https://evil.example"],
    ["a protocol-relative URL", "//evil.example"],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a backslash", "/\\evil.example"],
    ["a tab that the URL parser drops", "/\t/evil.example"],
    ["a newline", "/\n/evil.example"],
    ["a dot segment that collapses to //", "/.//evil.example"],
    ["an encoded dot segment that collapses to //", "/%2e%2e//evil.example"],
    ["a parent segment that collapses to //", "/a/..//evil.example"],
    ["the sign-in page", "/login"],
    ["the sign-in page with a query", "/login?next=/brands"],
    ["the auth callback", "/auth/callback?code=abc"],
    ["sign-out", "/auth/signout"],
    ["an over-long path", `/${"a".repeat(2048)}`],
  ])("falls back to / for %s", (_label, raw) => {
    expect(safeNextPath(raw)).toBe("/");
  });
});

describe("loginPath", () => {
  it("is plain /login with nothing to carry", () => {
    expect(loginPath()).toBe("/login");
    expect(loginPath({ next: "/" })).toBe("/login");
  });

  it("carries a safe next path, encoded", () => {
    expect(loginPath({ next: "/brands?thread=1" })).toBe(
      "/login?next=%2Fbrands%3Fthread%3D1",
    );
  });

  it("drops an unsafe next path but keeps the error code", () => {
    expect(loginPath({ next: "//evil.example", error: "missing_code" })).toBe(
      "/login?error=missing_code",
    );
  });

  it("carries both next and error", () => {
    expect(loginPath({ next: "/brands", error: "provider" })).toBe(
      "/login?next=%2Fbrands&error=provider",
    );
  });
});

describe("callbackUrl", () => {
  it("points at /auth/callback on the same origin", () => {
    expect(callbackUrl("http://127.0.0.1:3000", null)).toBe(
      "http://127.0.0.1:3000/auth/callback",
    );
  });

  it("carries a deep link in next", () => {
    expect(
      callbackUrl("http://127.0.0.1:3000", "/brands/demo-foods?thread=42"),
    ).toBe(
      "http://127.0.0.1:3000/auth/callback?next=%2Fbrands%2Fdemo-foods%3Fthread%3D42",
    );
  });

  it("never carries an off-site next", () => {
    expect(callbackUrl("https://os.example.com", "https://evil.example")).toBe(
      "https://os.example.com/auth/callback",
    );
  });
});

describe("decideRoute", () => {
  const signedOut = { search: "", signedIn: false };

  it("sends a signed-out visitor from / to /login", () => {
    expect(decideRoute({ ...signedOut, pathname: "/" })).toEqual({
      action: "redirect",
      location: "/login",
    });
  });

  it("keeps a signed-out deep link in next", () => {
    expect(
      decideRoute({
        pathname: "/brands/demo-foods",
        search: "?tab=ads&thread=42",
        signedIn: false,
      }),
    ).toEqual({
      action: "redirect",
      location: "/login?next=%2Fbrands%2Fdemo-foods%3Ftab%3Dads%26thread%3D42",
    });
  });

  it("never puts an off-site path in next", () => {
    expect(decideRoute({ ...signedOut, pathname: "//evil.example" })).toEqual({
      action: "redirect",
      location: "/login",
    });
  });

  it.each(["/login", "/auth/callback", "/auth/signout", "/_next/static/a.js"])(
    "lets a signed-out visitor reach %s",
    (pathname) => {
      expect(decideRoute({ ...signedOut, pathname })).toEqual({
        action: "continue",
      });
    },
  );

  it.each(["/", "/brands/demo-foods", "/login"])(
    "lets a signed-in person reach %s",
    (pathname) => {
      expect(decideRoute({ pathname, search: "", signedIn: true })).toEqual({
        action: "continue",
      });
    },
  );
});

describe("parseLoginError", () => {
  it("reads known codes", () => {
    expect(parseLoginError("missing_code")).toBe("missing_code");
    expect(parseLoginError("exchange_failed")).toBe("exchange_failed");
    expect(parseLoginError("provider")).toBe("provider");
    expect(parseLoginError("not_configured")).toBe("not_configured");
    expect(parseLoginError("not_allowed")).toBe("not_allowed");
    expect(parseLoginError(["provider", "missing_code"])).toBe("provider");
  });

  it("returns null when there is no error", () => {
    expect(parseLoginError(undefined)).toBeNull();
    expect(parseLoginError(null)).toBeNull();
    expect(parseLoginError("")).toBeNull();
  });

  it("turns any other text into unknown", () => {
    expect(parseLoginError("Call this number to unlock")).toBe("unknown");
  });
});
