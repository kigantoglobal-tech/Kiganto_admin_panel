import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { getMe, type Me, MeUnavailableError } from "@/lib/auth/me";
import { roleLabel } from "@/lib/enums";
import { SignOutButton } from "../auth/signout/sign-out-button";

export const metadata: Metadata = { title: "No access · Kiganto OS" };

/**
 * /no-access (docs/09 §4). Outside the (app) shell, so a session without a
 * person never sees any role's menu. It explains and offers Sign out.
 * TODO(P1-T17): the request access panel (F17) joins this page.
 */
export default function NoAccessPage() {
  return (
    <main className="bg-muted/40 flex flex-1 items-center justify-center px-4 py-12">
      <Suspense fallback={<p className="sr-only">Checking your access</p>}>
        <NoAccessPanel />
      </Suspense>
    </main>
  );
}

async function NoAccessPanel() {
  // Request time only, as in app/(app)/layout.tsx: the session check reads the clock.
  await io();
  let me: Me | null;
  try {
    me = await getMe();
  } catch (error) {
    if (!(error instanceof MeUnavailableError)) throw error;
    return (
      <ErrorState
        title="Kiganto OS could not load your account"
        description="We could not check your access just now. Nothing was changed. Try again in a moment."
      />
    );
  }

  if (me === null) {
    return (
      <NoAccess
        headingLevel={1}
        title="This account has no access yet"
        actions={<SignOutButton />}
      >
        <p>
          You are signed in, but this account is not linked to a person who
          works at Kiganto, or that access has ended. Ask HR to check your work
          email, or sign out and use your company Google account.
        </p>
      </NoAccess>
    );
  }

  return (
    <NoAccess
      headingLevel={1}
      title="You do not have access to that page"
      actions={
        <>
          <Link href="/" className={buttonVariants()}>
            Go to home
          </Link>
          <SignOutButton />
        </>
      }
    >
      <p>
        Your role, {roleLabel(me.role)}, does not include it, or the record is
        not shared with you. Ask your team lead if you need it.
      </p>
    </NoAccess>
  );
}
