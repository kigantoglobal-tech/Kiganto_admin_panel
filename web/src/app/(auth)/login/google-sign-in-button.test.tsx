import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, googleSignInAvailability } from "@/lib/supabase/browser";
import { GoogleSignInButton } from "./google-sign-in-button";
import { AUTH_UNREACHABLE_MESSAGE, GOOGLE_OFF_MESSAGE } from "./messages";

vi.mock("@/lib/supabase/browser", () => ({
  createClient: vi.fn(),
  googleSignInAvailability: vi.fn(),
}));

const signInWithOAuth = vi.fn();

beforeEach(() => {
  signInWithOAuth.mockReset();
  vi.mocked(googleSignInAvailability).mockReset();
  vi.mocked(createClient).mockReturnValue({
    auth: { signInWithOAuth },
  } as unknown as ReturnType<typeof createClient>);
});

afterEach(() => {
  // Vitest runs without globals, so Testing Library cannot clean up by itself.
  cleanup();
  window.history.replaceState(null, "", "/");
});

function button() {
  return screen.getByRole("button", { name: "Sign in with Google" });
}

describe("GoogleSignInButton", () => {
  it("has an accessible name", () => {
    render(<GoogleSignInButton />);
    expect(button()).toBeEnabled();
  });

  it("is disabled when sign-in is not set up", () => {
    render(<GoogleSignInButton disabled />);
    expect(button()).toBeDisabled();
  });

  it("starts Google sign-in back to /auth/callback with the deep link", async () => {
    window.history.replaceState(
      null,
      "",
      "/login?next=%2Fbrands%2Fdemo-foods%3Fthread%3D42",
    );
    vi.mocked(googleSignInAvailability).mockResolvedValue("on");
    signInWithOAuth.mockResolvedValue({ data: {}, error: null });

    render(<GoogleSignInButton />);
    fireEvent.click(button());

    await vi.waitFor(() => expect(signInWithOAuth).toHaveBeenCalledTimes(1));
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=%2Fbrands%2Fdemo-foods%3Fthread%3D42`,
      },
    });
    expect(button()).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says plainly when Google sign-in is switched off", async () => {
    vi.mocked(googleSignInAvailability).mockResolvedValue("off");

    render(<GoogleSignInButton />);
    fireEvent.click(button());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      GOOGLE_OFF_MESSAGE,
    );
    expect(signInWithOAuth).not.toHaveBeenCalled();
    expect(button()).toBeEnabled();
  });

  it("says plainly when the auth server cannot be reached", async () => {
    vi.mocked(googleSignInAvailability).mockResolvedValue("unreachable");

    render(<GoogleSignInButton />);
    fireEvent.click(button());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      AUTH_UNREACHABLE_MESSAGE,
    );
  });

  it("shows the provider's error as it is", async () => {
    vi.mocked(googleSignInAvailability).mockResolvedValue("unknown");
    signInWithOAuth.mockResolvedValue({
      data: {},
      error: { message: "Unsupported provider: provider is not enabled" },
    });

    render(<GoogleSignInButton />);
    fireEvent.click(button());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Google sign-in could not start: Unsupported provider: provider is not enabled",
    );
    expect(button()).toBeEnabled();
  });
});
