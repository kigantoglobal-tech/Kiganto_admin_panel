import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { RequestAccessPanel } from "@/components/access/RequestAccessPanel";
import { requestedScope } from "@/components/access/scope";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { SplitPage, type Step } from "@/components/layout/SplitPage";
import { buttonVariants } from "@/components/ui/button";
import { getMe, type Me, MeUnavailableError } from "@/lib/auth/me";
import { roleLabel } from "@/lib/enums";
import { SignOutButton } from "../auth/signout/sign-out-button";

export const metadata: Metadata = { title: "No access · Kiganto OS" };

/** Nothing is recorded or sent by itself when a stranger signs in, and the steps say so. */
const NEXT: readonly Step[] = [
  {
    title: "Tell HR",
    text: "Send them your work email and the name of your manager. The panel sends nothing by itself.",
  },
  {
    title: "HR adds you",
    text: "With your role, department and manager, or they correct the email on your record.",
  },
  {
    title: "Sign in again",
    text: "You then see the pages of your role.",
  },
];

/**
 * /no-access (docs/09 §4). Outside the (app) shell, so a session without a
 * person never sees any role's menu. It explains and offers Sign out.
 * With ?brand=<slug> or ?project=<code> (a link from a record the person
 * cannot open), a person who works here also gets "Request access" with a
 * reason (F17, P1-T17); the database decides who approves and what is shown.
 */
export default function NoAccessPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <main className="relative flex flex-1 flex-col">
      <Suspense fallback={<p className="sr-only">Checking your access</p>}>
        <NoAccessPanel searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function NoAccessPanel({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Request time only, as in app/(app)/layout.tsx: the session check reads the clock.
  await io();
  let me: Me | null;
  try {
    me = await getMe();
  } catch (error) {
    if (!(error instanceof MeUnavailableError)) throw error;
    return (
      <Middle>
        <ErrorState
          title="Kiganto OS could not load your account"
          description="We could not check your access just now. Nothing was changed. Try again in a moment."
        />
      </Middle>
    );
  }

  if (me === null) {
    return (
      <SplitPage
        headingId="no-access-heading"
        title="This account has no access yet"
        lede="You are signed in, but this account is not linked to a person who works at Kiganto, or that access has ended. Nothing in the panel is visible until it is. If you have another company Google account, sign out and use that one."
        stepsTitle="What happens next"
        steps={NEXT}
      >
        <div>
          <SignOutButton />
        </div>
      </SplitPage>
    );
  }

  const scope = requestedScope(await searchParams);
  if (scope) {
    return (
      <Middle>
        <RequestAccessPanel
          headingLevel={1}
          scopeType={scope.scopeType}
          reference={scope.reference}
          canRequest={me.role !== "portal_admin"}
          actions={
            <>
              <Link href="/" className={buttonVariants({ variant: "outline" })}>
                Go to home
              </Link>
              <SignOutButton />
            </>
          }
        />
      </Middle>
    );
  }

  return (
    <Middle>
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
    </Middle>
  );
}

/** A panel in the middle of the page. */
function Middle({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-12">
      {children}
    </div>
  );
}
