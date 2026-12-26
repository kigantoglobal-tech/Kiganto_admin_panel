import { Suspense } from "react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { GoogleSignInButton } from "./google-sign-in-button";
import { LoginAlert } from "./login-alert";
import { LoginError } from "./login-error";
import { notConfiguredMessage } from "./messages";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  // NEXT_PUBLIC_ settings are fixed at build time, so this check is part of
  // the prerendered page. A wrong key throws here and fails the build.
  const env = getSupabaseEnv();

  return (
    <main className="bg-muted/40 flex flex-1 items-center justify-center px-4 py-12">
      <ThemeToggle className="fixed top-4 right-4" />
      <section
        aria-labelledby="login-heading"
        className="bg-card text-card-foreground w-full max-w-sm rounded-xl border p-6 shadow-sm sm:p-8"
      >
        <h1 id="login-heading" className="text-2xl font-semibold">
          Kiganto OS
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Sign in with your company Google account.
        </p>
        <div className="mt-6 flex flex-col gap-4">
          {env.configured ? null : (
            <LoginAlert>{notConfiguredMessage(env.missing)}</LoginAlert>
          )}
          <Suspense fallback={null}>
            <LoginError searchParams={searchParams} />
          </Suspense>
          <GoogleSignInButton disabled={!env.configured} />
        </div>
      </section>
    </main>
  );
}
