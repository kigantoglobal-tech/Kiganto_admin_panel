// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { errorThemeCss } from "next/dist/client/components/builtin/error-styles";
import { describe, expect, it, vi } from "vitest";
import {
  contentSecurityPolicy,
  NEXT_STYLE_HASHES,
  securityHeaders,
  supabaseSources,
} from "@/lib/security-headers";
import nextConfig from "../next.config";

// P1-T27, P5-T01: the headers come from Next.js itself, so they reach
// server-rendered pages on any host (scripts/smoke-app.mjs checks the same
// names on staging).
const URL_ = "https://fictional.supabase.co";
const sha = (text: string) =>
  `sha256-${createHash("sha256").update(text, "utf8").digest("base64")}`;

function directives(value: string): Map<string, string[]> {
  return new Map(
    value.split(";").map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/);
      return [name, sources];
    }),
  );
}
const read = (options: Parameters<typeof contentSecurityPolicy>[0]) =>
  directives(contentSecurityPolicy(options));

describe("next.config", () => {
  it("sends the security headers on every path, for the address the build got", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_);
    try {
      expect(await nextConfig.headers?.()).toEqual([
        { source: "/:path*", headers: securityHeaders({ supabaseUrl: URL_ }) },
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("uses no experimental part of Next.js", () => {
    expect(nextConfig.experimental).toBeUndefined();
  });

  it("does not announce the framework (X-Powered-By off)", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

describe("the headers beside the policy", () => {
  const byName = new Map(
    securityHeaders({ supabaseUrl: URL_ }).map((h) => [
      h.key.toLowerCase(),
      h.value,
    ]),
  );

  it("cannot be framed, sniffed or read over http", () => {
    expect(byName.get("x-frame-options")).toBe("DENY");
    expect(byName.get("x-content-type-options")).toBe("nosniff");
    expect(byName.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    const hsts = byName.get("strict-transport-security") ?? "";
    expect(
      Number(/^max-age=(\d+)/.exec(hsts)?.[1] ?? 0),
    ).toBeGreaterThanOrEqual(31536000);
    expect(hsts).toContain("includeSubDomains");
  });

  it("shares its window with no other site, and nothing needs it to (P5-T01)", () => {
    expect(byName.get("cross-origin-opener-policy")).toBe("same-origin");
    // same-origin breaks a sign-in in a second window and anything that talks
    // to the window it opened. Neither is used: sign-in is a redirect.
    const files = import.meta.glob(["./**/*.{ts,tsx}", "!./**/*.test.*"], {
      query: "?raw",
      import: "default",
      eager: true,
    }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThan(200);
    const users = Object.entries(files)
      .filter(([, text]) =>
        /window\.(open|opener)\b|skipBrowserRedirect/.test(text),
      )
      .map(([name]) => name);
    expect(users).toEqual([]);
  });

  it("switches off what the panel never uses", () => {
    const value = byName.get("permissions-policy") ?? "";
    for (const feature of ["camera", "microphone", "geolocation", "payment"])
      expect(value).toContain(`${feature}=()`);
    // Every entry is off: nothing is granted by mistake.
    expect(value).toMatch(/^[a-z-]+=\(\)(, [a-z-]+=\(\))*$/);
  });
});

describe("the content security policy", () => {
  const policy = read({ supabaseUrl: URL_ });

  it("allows scripts from this site and Next.js' inline ones, no eval, no other host", () => {
    expect(policy.get("script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(policy.get("script-src-attr")).toEqual(["'none'"]);
  });

  it("has no hash or nonce beside 'unsafe-inline': browsers would then ignore it and every page would break", () => {
    for (const [name, sources] of policy)
      if (sources.includes("'unsafe-inline'"))
        expect(sources.join(" "), name).not.toMatch(/'(sha\d+|nonce)-/);
  });

  it("carries the hashes of the styles in Next.js' own error pages as installed", () => {
    // Red after a Next.js update: put the new values into lib/security-headers.ts.
    const notFound = /__html: `([^`]*)`/.exec(
      readFileSync(
        "node_modules/next/dist/client/components/http-access-fallback/error-fallback.js",
        "utf8",
      ),
    )?.[1];
    expect(NEXT_STYLE_HASHES).toEqual([
      sha(errorThemeCss),
      sha(notFound ?? ""),
    ]);
    expect(policy.get("style-src-elem")).toEqual([
      "'self'",
      ...NEXT_STYLE_HASHES.map((hash) => `'${hash}'`),
    ]);
  });

  it("talks to this site and to our Supabase only: https, and wss for Realtime", () => {
    expect(policy.get("connect-src")).toEqual([
      "'self'",
      URL_,
      "wss://fictional.supabase.co",
    ]);
  });

  it("closes what the panel does not use", () => {
    expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
    expect(policy.get("frame-src")).toEqual(["'none'"]);
    expect(policy.get("object-src")).toEqual(["'none'"]);
    expect(policy.get("base-uri")).toEqual(["'self'"]);
    expect(policy.get("form-action")).toEqual(["'self'"]);
    expect(policy.get("default-src")).toEqual(["'self'"]);
  });

  it("has no wildcard, no eval and no bare scheme for scripts and connections", () => {
    for (const name of ["default-src", "script-src", "connect-src"])
      for (const source of policy.get(name) ?? [])
        expect(source, name).not.toMatch(
          /\*|unsafe-eval|^https?:$|^wss?:$|^data:|^blob:/,
        );
  });

  it("lets the dev server work, and only there", () => {
    const dev = read({ supabaseUrl: URL_, development: true });
    expect(dev.get("script-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "'unsafe-eval'",
    ]);
    expect(dev.get("connect-src")).toContain("ws://127.0.0.1:*");
  });
});

describe("supabaseSources", () => {
  it.each([
    [
      "https://abc.supabase.co/",
      ["https://abc.supabase.co", "wss://abc.supabase.co"],
    ],
    [
      "http://127.0.0.1:54321",
      ["http://127.0.0.1:54321", "ws://127.0.0.1:54321"],
    ],
    [undefined, []],
    ["", []],
    ["not an address", []],
    ["javascript:alert(1)", []],
  ])("%s", (url, sources) => {
    expect(supabaseSources(url)).toEqual(sources);
  });

  it("takes the host only: nothing in the address can add a directive", () => {
    expect(supabaseSources("https://abc.supabase.co/x;script-src *")).toEqual([
      "https://abc.supabase.co",
      "wss://abc.supabase.co",
    ]);
  });
});
