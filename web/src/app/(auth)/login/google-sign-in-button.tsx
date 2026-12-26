"use client";

import { LoaderCircle, LogIn } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { createClient, googleSignInAvailability } from "@/lib/supabase/browser";
import { callbackUrl } from "@/lib/supabase/routes";
import { LoginAlert } from "./login-alert";
import {
  AUTH_UNREACHABLE_MESSAGE,
  GOOGLE_OFF_MESSAGE,
  signInStartFailedMessage,
} from "./messages";

export function GoogleSignInButton({
  disabled = false,
}: {
  disabled?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setPending(true);
    setError(null);
    const problem = await startGoogleSignIn();
    if (problem) {
      setError(problem);
      setPending(false);
    }
    // No problem: the browser is on its way to Google, so stay busy.
  }

  return (
    <div className="flex flex-col gap-3">
      <Button
        type="button"
        size="lg"
        className="w-full"
        onClick={signIn}
        disabled={disabled || pending}
        focusableWhenDisabled={pending}
        aria-busy={pending || undefined}
      >
        {pending ? (
          <LoaderCircle
            aria-hidden="true"
            className="motion-safe:animate-spin"
          />
        ) : (
          <LogIn aria-hidden="true" />
        )}
        Sign in with Google
      </Button>
      {error ? <LoginAlert>{error}</LoginAlert> : null}
    </div>
  );
}

/**
 * Google's `hd` (hosted domain) parameter: the account chooser shows only
 * accounts on the company Workspace domain (QUESTIONS Q-01). It is a hint
 * for the person, not a check: anyone can drop it from the URL. The Before
 * User Created hook refuses every other domain, and neither the hook nor the
 * linking trigger reads the `hd` claim (BUILD_PLAN P1-T06g).
 */
export const GOOGLE_HOSTED_DOMAIN_HINT = "kigantoglobal.com";

/** Starts the Google redirect. Returns a message for the person, or null once on the way. */
async function startGoogleSignIn(): Promise<string | null> {
  try {
    const availability = await googleSignInAvailability();
    if (availability === "off") return GOOGLE_OFF_MESSAGE;
    if (availability === "unreachable") return AUTH_UNREACHABLE_MESSAGE;

    const next = new URLSearchParams(window.location.search).get("next");
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callbackUrl(window.location.origin, next),
        queryParams: { hd: GOOGLE_HOSTED_DOMAIN_HINT },
      },
    });
    return error ? signInStartFailedMessage(error.message) : null;
  } catch (thrown) {
    return signInStartFailedMessage(
      thrown instanceof Error ? thrown.message : "unknown error",
    );
  }
}
