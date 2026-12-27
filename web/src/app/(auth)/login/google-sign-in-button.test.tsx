import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, googleSignInAvailability } from "@/lib/supabase/browser";
import {
  GOOGLE_HOSTED_DOMAIN_HINT,
  GoogleSignInButton,
} from "./google-sign-in-button";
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
        queryParams: { hd: "kigantoglobal.com" },
      },
    });
    expect(button()).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("asks Google for company accounts only (hd hint, Q-01)", async () => {
    vi.mocked(googleSignInAvailability).mockResolvedValue("on");
    signInWithOAuth.mockResolvedValue({ data: {}, error: null });

    render(<GoogleSignInButton />);
    fireEvent.click(button());

    await vi.waitFor(() => expect(signInWithOAuth).toHaveBeenCalledTimes(1));
    const [{ options }] = signInWithOAuth.mock.calls[0] as [
      { options: { redirectTo: string; queryParams?: Record<string, string> } },
    ];
    // Exactly the company Workspace domain: no subdomain, no "*", nothing else.
    expect(GOOGLE_HOSTED_DOMAIN_HINT).toBe("kigantoglobal.com");
    expect(options.queryParams).toEqual({ hd: "kigantoglobal.com" });
    // Without a deep link the callback has no next parameter.
    expect(options.redirectTo).toBe(`${window.location.origin}/auth/callback`);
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

  it.each([
    [
      "answers with an error",
      () =>
        signInWithOAuth.mockResolvedValue({
          data: {},
          error: { message: "Unsupported provider: provider is not enabled" },
        }),
    ],
    [
      "throws",
      () =>
        signInWithOAuth.mockRejectedValue(
          new Error("connect ECONNREFUSED 10.0.0.5:9999"),
        ),
    ],
  ])(
    "says it in our words when the provider %s (P5-T01 L-8)",
    async (_, set) => {
      vi.mocked(googleSignInAvailability).mockResolvedValue("unknown");
      set();

      render(<GoogleSignInButton />);
      fireEvent.click(button());

      expect((await screen.findByRole("alert")).textContent).toBe(
        "Google sign-in could not start. Try again. If it keeps failing, contact IT.",
      );
      expect(button()).toBeEnabled();
    },
  );
});
