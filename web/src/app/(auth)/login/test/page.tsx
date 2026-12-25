import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { TEST_EMAIL_DOMAIN, testSignInEnabled } from "./gate";
import { TestSignInForm } from "./test-sign-in-form";

// No page title of its own: where the page is off, its 404 must not name it.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * /login/test: the local and CI test sign-in for e2e (see gate.ts). Where it
 * is off, this is a 404 page with no form.
 *
 * Checked in four places:
 *  - for each request, in the proxy (lib/supabase/proxy.ts): where the
 *    setting is off at run time, the answer is a plain 404 before the page
 *    starts. The page cannot do this itself: with Next.js Cache Components a
 *    request-time check in the page runs after the shell, and a 200 status,
 *    have been sent;
 *  - when the page is prerendered at build time: a build made without the
 *    setting holds only the 404 page, with a real 404 status;
 *  - for each request (TestSignIn below): a build moved to an environment
 *    where the setting is off shows the 404 page and no form, should the
 *    proxy ever be bypassed;
 *  - in the Server Action.
 */
export default function TestSignInPage() {
  if (!testSignInEnabled()) notFound();

  return (
    <Suspense fallback={null}>
      <TestSignIn />
    </Suspense>
  );
}

async function TestSignIn() {
  await connection();
  if (!testSignInEnabled()) notFound();

  return (
    <main className="bg-muted/40 flex flex-1 items-center justify-center px-4 py-12">
      <section
        aria-labelledby="test-login-heading"
        className="bg-card text-card-foreground w-full max-w-sm rounded-xl border p-6 shadow-sm sm:p-8"
      >
        <h1 id="test-login-heading" className="text-2xl font-semibold">
          Test sign-in
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          For automated tests in local development and CI only. Fictional
          accounts on {TEST_EMAIL_DOMAIN}.
        </p>
        <div className="mt-6">
          <TestSignInForm />
        </div>
      </section>
    </main>
  );
}
