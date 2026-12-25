// @vitest-environment node
import { describe, expect, it } from "vitest";
import nextConfig, { SECURITY_HEADERS } from "../next.config";

// P1-T27: the baseline headers come from Next.js itself, so they reach
// server-rendered pages on any host (scripts/smoke-app.mjs checks the same
// names on staging).
describe("next.config security headers", () => {
  it("sets the baseline headers on every path", async () => {
    const rules = await nextConfig.headers?.();
    expect(rules).toEqual([
      { source: "/:path*", headers: [...SECURITY_HEADERS] },
    ]);
    const byName = new Map(
      SECURITY_HEADERS.map((h) => [h.key.toLowerCase(), h.value]),
    );
    expect(byName.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    expect(byName.get("x-frame-options")).toBe("DENY");
    expect(byName.get("x-content-type-options")).toBe("nosniff");
    expect(byName.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(byName.get("strict-transport-security")).toMatch(/^max-age=(\d+)/);
    const maxAge = Number(
      /max-age=(\d+)/.exec(byName.get("strict-transport-security") ?? "")?.[1],
    );
    expect(maxAge).toBeGreaterThanOrEqual(31536000);
  });

  it("does not announce the framework (X-Powered-By off)", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
