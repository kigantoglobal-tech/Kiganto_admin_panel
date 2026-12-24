import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { istDateKey } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { JoinerApprovalWindow } from "./_components/JoinerApprovalCard";
import { JoinerSetupPanel } from "./_components/JoinerSetupPanel";
import {
  type JoinerProgress,
  type JoinerSheet,
  loadJoinerProgress,
  loadJoinerSheet,
  loadPanelOptions,
} from "./_components/JoinerSetupPanel.data";
import { JoinersTable } from "./_components/JoinersTable";
import { loadJoiners } from "./_components/JoinersTable.data";
import { SetupRequestWindow } from "./_components/SetupRequestCard";

export const metadata: Metadata = { title: "People · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function one(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

/**
 * /people (P1-T21): the Joiners tab and the New joiner side panel (docs/09
 * §8). The people directory and profiles are P4-T06's; this page holds the
 * Joiners tab until then. HR fills joiner sheets; the Founder and the
 * Business Head read them (joiner_setups RLS). ?joiner=<id> (or new) opens
 * the panel; ?setup_request=<id> opens a setup request in the centred window
 * for its approver, from the bell, an email or an alert; ?joiner_approval=<id>
 * opens a joiner sheet sent for approval the same way (P1-T21 round 2: a role
 * HR does not add alone is approved by the Business Head or the Founder).
 *
 * requireMe() first. Every read is as the person; the database decides
 * every write (G-04).
 */
export default async function PeoplePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const params = await searchParams;
  const joinerParam = one(params.joiner);
  const requestParam = one(params.setup_request);
  const requestId =
    requestParam && UUID.test(requestParam) ? requestParam : null;
  const approvalParam = one(params.joiner_approval);
  const approvalId =
    approvalParam && UUID.test(approvalParam) ? approvalParam : null;
  const isHr = me.role === "hr";
  const seesJoiners = ["hr", "founder", "business_head"].includes(me.role);

  const requestWindow = requestId ? (
    <SetupRequestWindow requestId={requestId} closeHref="/people" />
  ) : approvalId ? (
    <JoinerApprovalWindow setupId={approvalId} closeHref="/people" />
  ) : null;

  if (!seesJoiners) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">People</h1>
        <EmptyState title="The people directory is not open yet">
          New joiner approvals that HR sends you open here and in your
          notifications.
        </EmptyState>
        {requestWindow}
      </div>
    );
  }

  const supabase = await createClient();
  const [rows, options] = await Promise.all([
    loadJoiners(supabase),
    loadPanelOptions(supabase),
  ]);

  let sheet: JoinerSheet | null = null;
  let progress: JoinerProgress | null = null;
  let panelState: "closed" | "open" | "missing" | "error" = "closed";
  if (joinerParam === "new" && isHr) {
    panelState = "open";
  } else if (joinerParam && UUID.test(joinerParam)) {
    const loaded = await loadJoinerSheet(supabase, joinerParam);
    if (loaded === "error") panelState = "error";
    else if (!loaded) panelState = "missing";
    else {
      sheet = loaded;
      panelState = "open";
      if (loaded.status === "created" && loaded.personId) {
        const p = await loadJoinerProgress(supabase, loaded.personId);
        progress = p === "error" ? null : p;
      }
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-2xl font-semibold">People</h1>
        {isHr ? (
          <Link
            href="/people?joiner=new"
            scroll={false}
            className={buttonVariants()}
          >
            <Plus aria-hidden="true" />
            New joiner
          </Link>
        ) : null}
      </div>
      <nav aria-label="People tabs" className="flex gap-1.5">
        <span
          aria-current="page"
          className="bg-primary text-primary-foreground border-primary rounded-full border px-3 py-1 text-sm"
        >
          Joiners
        </span>
      </nav>
      {rows === null ? (
        <ErrorState description="The joiners could not be loaded. Nothing was changed. Try again in a moment." />
      ) : (
        <JoinersTable
          rows={rows}
          departments={options?.departments ?? []}
          today={istDateKey(new Date())}
          selectedId={sheet?.id ?? null}
        />
      )}
      {panelState === "open" && options ? (
        <JoinerSetupPanel
          key={sheet?.id ?? "new"}
          options={options}
          sheet={sheet}
          progress={progress}
          canEdit={isHr}
          closeHref="/people"
        />
      ) : panelState === "open" ? (
        <ErrorState description="The joiner panel could not be loaded. Try again in a moment." />
      ) : panelState === "missing" ? (
        <p className="text-sm" role="status">
          That joiner sheet is not shared with you, or it does not exist.
        </p>
      ) : panelState === "error" ? (
        <ErrorState description="The joiner sheet could not be loaded. Try again in a moment." />
      ) : null}
      {requestWindow}
    </div>
  );
}
