"use client";

import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import { LoginAlert } from "../login-alert";
import { testSignIn, type TestSignInState } from "./actions";
import {
  TEST_EMAIL_DOMAIN,
  TEST_PASSWORD_MAX,
  TEST_PASSWORD_MIN,
} from "./gate";

const initialState: TestSignInState = { error: null };

/** Email and password form for test accounts. Plain labels, errors in words (docs/09). */
export function TestSignInForm() {
  const next = useSearchParams().get("next") ?? "";
  const [state, formAction, pending] = useActionState(
    keepTyped(testSignIn, "harmless"),
    initialState,
  );

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {state.error ? <LoginAlert>{state.error}</LoginAlert> : null}
      <input type="hidden" name="next" value={next} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="test-email" className="text-sm font-medium">
          Test account email
        </label>
        <input
          id="test-email"
          name="email"
          type="email"
          autoComplete="username"
          required
          placeholder={`name.test@${TEST_EMAIL_DOMAIN}`}
          className="border-input bg-background h-9 rounded-lg border px-3 text-sm"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="test-password" className="text-sm font-medium">
          Password
        </label>
        <input
          id="test-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          minLength={TEST_PASSWORD_MIN}
          maxLength={TEST_PASSWORD_MAX}
          className="border-input bg-background h-9 rounded-lg border px-3 text-sm"
        />
      </div>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Signing in" : "Sign in with a test account"}
      </Button>
    </form>
  );
}
