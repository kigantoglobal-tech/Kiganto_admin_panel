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
    expect(redirectToPath("/login", 303).status).toBe(303);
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
