import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { istDateKey } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { isTop } from "@/lib/top";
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
import { countJoiners, loadJoiners } from "./_components/JoinersTable.data";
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
import { PEOPLE_TABS } from "./_lib/tabs";

export const metadata: Metadata = { title: "People · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * From 1180 px on the page moves aside for the joiner panel (P:264): 560 px
 * and a gap of 28, less what is free beside the 1320 px column anyway.
 */
const ASIDE =
  "group/people min-[1180px]:has-[[data-joiner-panel]]:pr-[calc(588px-clamp(16px,3vw,40px)-max(0px,50vw-776px))]";

function one(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

/**
 * /people (P4-T06, docs/02 F21): the directory, leave, HR requests and
 * policies, beside P1-T21's Joiners tab and New joiner side panel (docs/09
 * §8). HR, the Founder and the Business Head fill joiner sheets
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
  const fillsSheets = me.role === "hr" || isTop(me.role);
  // The same three roles read the joiner sheets and may list who has left.
  const seesJoiners = seesLeavers(me.role);
  const shown = PEOPLE_TABS.filter((t) => t.id !== "joiners" || seesJoiners);
  const tab =
    joinerParam && seesJoiners
      ? "joiners"
      : (shown.find((t) => t.id === one(params.tab))?.id ?? "directory");
  const today = istDateKey(new Date());
  const supabase = seesJoiners ? await createClient() : null;
  const joiners =
    supabase && tab === "joiners" ? await loadJoiners(supabase, today) : null;
  const tabs = shown.map((t) =>
    t.id !== "joiners"
      ? t
      : {
          ...t,
          label:
            tab === "joiners" ? (
              withCount(t.label, joiners?.rows.length ?? null)
            ) : (
              // The page does not wait for the number.
              <Suspense fallback={t.label}>
                <JoinersLabel label={t.label} today={today} />
              </Suspense>
            ),
        },
  );

  return (
    <Page className={ASIDE}>
      <PageHead
        above={<PageBar pageKey="people" />}
        title="People"
        lede={
          me.role === "hr"
            ? "Employee master, joiners, leave, reviews and policies. Salary, bank and identity numbers are never kept here."
            : "Who works here, in which unit and for whom. Private details are read by HR only."
        }
        actions={
          fillsSheets ? (
            <Link
              href="/people?joiner=new"
              scroll={false}
              className={buttonVariants()}
            >
              <Plus aria-hidden="true" />
              New joiner
            </Link>
          ) : null
        }
      >
        <TabLinks label="People tabs" tabs={tabs} current={tab} />
      </PageHead>
      {tab === "joiners" ? (
        <JoinersTab joiner={joinerParam} joiners={joiners} today={today} />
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
    </Page>
  );
}

const withCount = (label: string, count: number | null) =>
  count === null ? label : `${label} · ${count}`;

/** "Joiners · 3": how many are on their way, for who may read the sheets. */
async function JoinersLabel({
  label,
  today,
}: {
  label: string;
  today: string;
}) {
  await requireMe();
  return withCount(label, await countJoiners(await createClient(), today));
}

/** P1-T21's tab and side panel. */
async function JoinersTab({
  joiner,
  joiners,
  today,
}: {
  joiner: string | null;
  joiners: Awaited<ReturnType<typeof loadJoiners>>;
  today: string;
}) {
  const me = await requireMe();
  const fillsSheets = me.role === "hr" || isTop(me.role);
  const supabase = await createClient();
  const options = await loadPanelOptions(supabase);

  let sheet: JoinerSheet | null = null;
  let progress: JoinerProgress | null = null;
  let panelState: "closed" | "open" | "missing" | "error" = "closed";
  if (joiner === "new" && fillsSheets) {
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
      {joiners === null ? (
        <ErrorState description="The joiners could not be loaded. Nothing was changed. Try again in a moment." />
      ) : (
        <JoinersTable
          rows={joiners.rows}
          finished={joiners.finished}
          departments={options?.departments ?? []}
          today={today}
          selectedId={sheet?.id ?? null}
        />
      )}
      {panelState === "open" || panelState === "error" ? (
        <>
          {/* Without a key, and also when this read failed: an open panel holds
              what is typed and decides itself when it starts anew. */}
          <JoinerSetupPanel
            options={panelState === "open" ? options : null}
            sheet={sheet}
            progress={progress}
            canEdit={fillsSheets}
            privateDetails={me.role === "hr"}
            closeHref="/people?tab=joiners"
          />
          {panelState === "error" || !options ? (
            <ErrorState description="The joiner sheet could not be loaded. Try again in a moment." />
          ) : null}
        </>
      ) : panelState === "missing" ? (
        <p className="text-sm" role="status">
          That joiner sheet is not shared with you, or it does not exist.
        </p>
      ) : null}
    </>
  );
}
