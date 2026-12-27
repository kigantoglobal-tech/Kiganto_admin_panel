import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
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
import { TabLinks } from "./_components/PeopleParts";
import {
  DirectoryTab,
  HrRequestsTab,
  LeaveTab,
  PoliciesTab,
} from "./_components/PeopleTabs";
import { SetupRequestWindow } from "./_components/SetupRequestCard";
import { ReviewsTab } from "./[id]/_components/ReviewTabs";
import { seesLeavers } from "./_lib/model";

export const metadata: Metadata = { title: "People · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function one(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

const TABS = [
  { id: "directory", label: "Directory", href: "/people" },
  { id: "joiners", label: "Joiners", href: "/people?tab=joiners" },
  { id: "leave", label: "Leave", href: "/people?tab=leave" },
  { id: "reviews", label: "Reviews", href: "/people?tab=reviews" },
  { id: "hr-requests", label: "HR requests", href: "/people?tab=hr-requests" },
  { id: "policies", label: "Policies", href: "/people?tab=policies" },
] as const;

/**
 * /people (P4-T06, docs/02 F21): the directory, leave, HR requests and
 * policies, beside P1-T21's Joiners tab and New joiner side panel (docs/09
 * §8). HR fills joiner sheets; the Founder and the Business Head read them
 * (joiner_setups RLS). ?joiner=<id> (or new) opens the panel over the Joiners
 * tab; ?setup_request=<id> and ?joiner_approval=<id> open their centred window
 * over any tab, from the bell, an email or an alert.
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
  // The same three roles read the joiner sheets and may list who has left.
  const seesJoiners = seesLeavers(me.role);
  const tabs = TABS.filter((t) => t.id !== "joiners" || seesJoiners);
  const tab =
    joinerParam && seesJoiners
      ? "joiners"
      : (tabs.find((t) => t.id === one(params.tab))?.id ?? "directory");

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
      <TabLinks label="People tabs" tabs={tabs} current={tab} />
      {tab === "joiners" ? (
        <JoinersTab joiner={joinerParam} />
      ) : tab === "leave" ? (
        <LeaveTab />
      ) : tab === "reviews" ? (
        <ReviewsTab />
      ) : tab === "hr-requests" ? (
        <HrRequestsTab />
      ) : tab === "policies" ? (
        <PoliciesTab />
      ) : (
        <DirectoryTab
          asked={{
            q: one(params.q) ?? "",
            department: one(params.department) ?? "",
            role: one(params.role) ?? "",
            status: one(params.status) ?? "",
          }}
          view={
            one(params.view) === "my-team"
              ? "my-team"
              : one(params.unit) === me.unit.code
                ? "unit-leads"
                : null
          }
        />
      )}
      {requestId ? (
        <SetupRequestWindow requestId={requestId} closeHref="/people" />
      ) : approvalId ? (
        <JoinerApprovalWindow setupId={approvalId} closeHref="/people" />
      ) : null}
    </div>
  );
}

/** P1-T21's tab and side panel, as they were. */
async function JoinersTab({ joiner }: { joiner: string | null }) {
  const me = await requireMe();
  const isHr = me.role === "hr";
  const supabase = await createClient();
  const [rows, options] = await Promise.all([
    loadJoiners(supabase),
    loadPanelOptions(supabase),
  ]);

  let sheet: JoinerSheet | null = null;
  let progress: JoinerProgress | null = null;
  let panelState: "closed" | "open" | "missing" | "error" = "closed";
  if (joiner === "new" && isHr) {
    panelState = "open";
  } else if (joiner && UUID.test(joiner)) {
    const loaded = await loadJoinerSheet(supabase, joiner);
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
    <>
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
          closeHref="/people?tab=joiners"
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
    </>
  );
}
