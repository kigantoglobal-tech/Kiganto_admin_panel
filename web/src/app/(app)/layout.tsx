import { type ReactNode, Suspense } from "react";
import { ErrorState } from "@/components/data/ErrorState";
import { AppShell } from "@/components/layout/AppShell";
import { ShellSkeleton } from "@/components/layout/ShellSkeleton";
import { initialsOf } from "@/components/layout/shell-types";
import { type Me, MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { roleLabel } from "@/lib/enums";
import { navForRole } from "@/lib/nav";

/**
 * The signed-in app (P1-T08, docs/09 §2). The proxy has already sent
 * signed-out visitors to /login; this layout asks the database who the
 * session belongs to (requireMe(), public.me()). No person means no access,
 * whatever the token says: a banned or unlinked account can still carry a
 * valid token until it expires (P1-T06a), so nothing here trusts the claims.
 * The check here only guards the shell: every page under (app) calls
 * requireMe() itself, because a layout does not stop the page below it
 * from rendering (P1-T08 security L-1).
 *
 * The request-time part sits behind Suspense (Cache Components); nothing
 * here uses "use cache", so no cookie is ever read inside a cache scope.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <SignedInShell>{children}</SignedInShell>
    </Suspense>
  );
}

async function SignedInShell({ children }: { children: ReactNode }) {
  // requireMe() runs at request time only (io()) and redirects: /login with
  // no session, /no-access with no person. Its redirect is rethrown below.
  let me: Me;
  try {
    me = await requireMe();
  } catch (error) {
    if (!(error instanceof MeUnavailableError)) throw error;
    // The database could not say who this is: say so, never guess a role.
    return (
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <ErrorState
          title="Kiganto OS could not load your account"
          description="We could not check your access just now. Nothing was changed. Try again in a moment."
        />
      </main>
    );
  }
  const entries = navForRole(me.role, {
    department: me.department?.code ?? null,
  });
  const name = me.person.display_name || me.person.full_name;
  return (
    <AppShell
      entries={entries}
      person={{
        name,
        roleLabel: roleLabel(me.role),
        initials: initialsOf(name),
        email: me.person.work_email,
      }}
      viewer={{ personId: me.person.id, name, role: me.role }}
    >
      {children}
    </AppShell>
  );
}
