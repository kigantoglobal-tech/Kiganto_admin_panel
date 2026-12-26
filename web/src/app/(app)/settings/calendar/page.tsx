import type { Metadata } from "next";
import Link from "next/link";
import { GoogleNotice } from "@/app/(app)/calendar/_components/WeekAgenda";
import { loadCalendarStatus } from "@/app/(app)/calendar/_lib/data";
import { requireMe } from "@/lib/auth/require-me";

export const metadata: Metadata = { title: "My calendar · Kiganto OS" };

const LINK = "text-link underline underline-offset-4";

/**
 * My calendar connection (Get started "Connect your Google Calendar"). The
 * company connects Google Calendar once, for everyone (P2-T08, docs/08 §4
 * option A), so there is nothing for a person to connect: the page says so,
 * and whether it is connected.
 */
export default async function MyCalendarPage() {
  const me = await requireMe();
  const status = await loadCalendarStatus();
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">My calendar</h1>
      <GoogleNotice status={status} />
      <p className="max-w-prose text-sm">
        You have nothing to connect yourself. The company connects Google
        Calendar once for everyone
        {me.role === "portal_admin" ? (
          <>
            , on{" "}
            <Link href="/admin/integrations" className={LINK}>
              Integrations
            </Link>
          </>
        ) : null}
        . The panel then asks Google only when you are busy, never what your
        meetings are called or who is in them.
      </p>
      <p className="text-sm">
        Your meetings are on the{" "}
        <Link href="/calendar" className={LINK}>
          calendar
        </Link>
        .
      </p>
    </div>
  );
}
