import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LoginError } from "./login-error";
import { loginErrorMessage, notConfiguredMessage } from "./messages";

async function renderLoginError(error?: string | string[]) {
  const searchParams = Promise.resolve(error === undefined ? {} : { error });
  render(await LoginError({ searchParams }));
}

afterEach(() => {
  // Vitest runs without globals, so Testing Library cannot clean up by itself.
  cleanup();
  vi.unstubAllEnvs();
});

describe("LoginError", () => {
  it("shows nothing without an error", async () => {
    await renderLoginError();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    "missing_code",
    "exchange_failed",
    "provider",
    "not_allowed",
  ] as const)("shows fixed text for %s", async (code) => {
    await renderLoginError(code);
    expect(screen.getByRole("alert")).toHaveTextContent(
      loginErrorMessage(code),
    );
  });

  it("never shows text from the URL", async () => {
    await renderLoginError("Call 000 to unlock your account");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Sign-in did not work. Try again.");
    expect(alert).not.toHaveTextContent("Call 000");
  });

  it("leaves not_configured to the notice on the page", async () => {
    await renderLoginError("not_configured");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("notConfiguredMessage", () => {
  const missing = ["NEXT_PUBLIC_SUPABASE_URL"];

  it("tells a developer what to set", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(notConfiguredMessage(missing)).toContain("NEXT_PUBLIC_SUPABASE_URL");
  });

  it("keeps production short", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(notConfiguredMessage(missing)).toBe(
      "Sign-in is not set up on this server yet. Contact IT.",
    );
  });
});
