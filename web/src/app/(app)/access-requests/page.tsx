import type { Metadata } from "next";
import Link from "next/link";
import {
  AccessRequestList,
  type AccessRequestRow,
} from "@/components/access/AccessRequestList";
import { focusedRequest } from "@/components/access/scope";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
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
  const head = (
    <PageHead
      title="Access requests"
      lede={
        <>
          Access is given for a set time and ends by itself. Going away?{" "}
          <Link
            href="/settings/delegation"
            className="text-link underline underline-offset-4"
          >
            Set up cover
          </Link>
          .
        </>
      }
    />
  );
  if (error)
    return (
      <Page>
        {head}
        <ErrorState title="Access requests could not be loaded" />
      </Page>
    );
  const rows = (data ?? []) as AccessRequestRow[];
  return (
    <Page>
      {head}
      <SaidArea place="access-requests">
        <Section id="decide" title="Waiting for you" card={false}>
          <AccessRequestList rows={rows} section="decide" focusId={focusId} />
        </Section>
        <Section id="mine" title="Your requests" card={false}>
          <AccessRequestList rows={rows} section="mine" focusId={focusId} />
        </Section>
        <Section id="others" title="Decided and other requests" card={false}>
          <AccessRequestList rows={rows} section="others" focusId={focusId} />
        </Section>
      </SaidArea>
    </Page>
  );
}
