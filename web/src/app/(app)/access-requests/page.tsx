import type { Metadata } from "next";
import Link from "next/link";
import {
  AccessRequestList,
  type AccessRequestRow,
} from "@/components/access/AccessRequestList";
import { focusedRequest } from "@/components/access/scope";
import { ErrorState } from "@/components/data/ErrorState";
import { SaidArea } from "@/components/forms/SaidArea";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Access requests · Kiganto OS" };

/**
 * Access requests (docs/02 F17, P1-T17): the requests waiting for the
 * person's decision (their team's, or those of someone they cover), their own
 * requests, and the rest they may read. public.access_requests_overview()
 * returns only rows the person may read (as the access_requests select
 * policy), with what they may do; the database decides every action.
 * ?request=<id> (notifications, the access_request_pending alert) scrolls to
 * that request and outlines it.
 */
export default async function AccessRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ request?: string | string[] }>;
}) {
  await requireMe();
  const focusId = focusedRequest((await searchParams).request);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("access_requests_overview");
  if (error) return <ErrorState title="Access requests could not be loaded" />;
  const rows = (data ?? []) as AccessRequestRow[];
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Access requests</h1>
        <p className="text-muted-foreground text-sm">
          Access is given for a set time and ends by itself. Going away?{" "}
          <Link
            href="/settings/delegation"
            className="text-link underline underline-offset-4"
          >
            Set up cover
          </Link>
          .
        </p>
      </div>
      <SaidArea place="access-requests">
        <section
          aria-labelledby="decide-heading"
          className="flex flex-col gap-3"
        >
          <h2 id="decide-heading" className="text-lg font-semibold">
            Waiting for you
          </h2>
          <AccessRequestList rows={rows} section="decide" focusId={focusId} />
        </section>
        <section aria-labelledby="mine-heading" className="flex flex-col gap-3">
          <h2 id="mine-heading" className="text-lg font-semibold">
            Your requests
          </h2>
          <AccessRequestList rows={rows} section="mine" focusId={focusId} />
        </section>
        <section
          aria-labelledby="others-heading"
          className="flex flex-col gap-3"
        >
          <h2 id="others-heading" className="text-lg font-semibold">
            Decided and other requests
          </h2>
          <AccessRequestList rows={rows} section="others" focusId={focusId} />
        </section>
      </SaidArea>
    </div>
  );
}
