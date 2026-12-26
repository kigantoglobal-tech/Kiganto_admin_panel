// @vitest-environment node
import { describe, expect, it } from "vitest";
import { redirectToPath } from "./redirect";

describe("redirectToPath", () => {
  it("sends a relative Location so the browser keeps its host", () => {
    const response = redirectToPath("/login?error=missing_code");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/login?error=missing_code");
  });

  it("can answer a POST with 303", () => {
    expect(redirectToPath("/login", { status: 303 }).status).toBe(303);
  });

  it("is never cached", () => {
    expect(redirectToPath("/").headers.get("cache-control")).toBe(
      "private, no-store",
    );
  });

  it("adds the headers @supabase/ssr asked for", () => {
    const headers = new Headers({
      "Cache-Control":
        "private, no-cache, no-store, must-revalidate, max-age=0",
      Expires: "0",
      Pragma: "no-cache",
    });
    const response = redirectToPath("/inbox", { headers });
    expect(response.headers.get("cache-control")).toBe(
      "private, no-cache, no-store, must-revalidate, max-age=0",
    );
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("location")).toBe("/inbox");
  });

  it("keeps its own Location even if the extra headers carry one", () => {
    const headers = new Headers({ Location: "https://evil.example/" });
    expect(redirectToPath("/inbox", { headers }).headers.get("location")).toBe(
      "/inbox",
    );
  });

  it.each([
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "evil.example",
  ])("never sends the browser off-site (%s)", (path) => {
    expect(redirectToPath(path).headers.get("location")).toBe("/");
  });
});
