import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { Card, TabLinks } from "@/app/(app)/people/_components/PeopleParts";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FormSelect } from "@/components/forms/FormSelect";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import {
  CandidateBoard,
  CandidateTable,
  CapacityGaps,
  InterviewTable,
  NoHiring,
  Note,
  RequisitionTable,
} from "./_components/HiringParts";
import {
  LIST_LIMIT,
  loadCandidates,
  loadCapacityGaps,
  loadInterviews,
  loadRequisitions,
} from "./_lib/data";
import {
  HIRING_ROLES,
  isMine,
  owesFeedback,
  raisesRequisitions,
} from "./_lib/model";

export const metadata: Metadata = { title: "Hiring · Kiganto OS" };

const TABS = [
  { id: "requisitions", label: "Requisitions", href: "/hiring" },
  { id: "candidates", label: "Candidates", href: "/hiring?tab=candidates" },
  { id: "interviews", label: "Interviews", href: "/hiring?tab=interviews" },
] as const;

/**
 * /hiring (P4-T07, docs/02 F21, docs/09 §4): requisitions, the candidate board
 * and list, and interviews. For the roles docs/04 §3 names; the database
 * decides every row.
 */
export default async function HiringPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const params = await searchParams;
  const allowed = HIRING_ROLES.includes(me.role);
  const tab = TABS.find((t) => t.id === one(params.tab))?.id ?? "requisitions";
  const requisition = one(params.requisition) ?? "";
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Hiring</h1>
        {allowed ? (
          <div className="flex flex-wrap items-center gap-2">
            <PageRemarksBar pageKey="hiring" />
            {raisesRequisitions(me.role) ? (
              <Link href="/hiring/new" className={buttonVariants()}>
                <Plus aria-hidden="true" />
                Raise a requisition
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
      {allowed ? (
        <>
          <TabLinks label="Hiring tabs" tabs={TABS} current={tab} />
          {tab === "candidates" ? (
            <CandidatesTab
              requisition={UUID.test(requisition) ? requisition : ""}
              view={one(params.view) ?? ""}
            />
          ) : tab === "interviews" ? (
            <InterviewsTab all={one(params.who) === "all"} />
          ) : (
            <RequisitionsTab closed={one(params.show) === "closed"} />
          )}
        </>
      ) : (
        <NoHiring />
      )}
    </div>
  );
}

function Failed({ what }: { what: string }) {
  return (
    <ErrorState
      description={`${what} could not be loaded. Nothing was changed. Try again in a moment.`}
    />
  );
}

async function RequisitionsTab({ closed }: { closed: boolean }) {
  const [list, gaps] = await Promise.all([
    loadRequisitions(closed),
    closed ? [] : loadCapacityGaps(),
  ]);
  return (
    <>
      {gaps === null ? (
        <Note>The capacity alerts could not be loaded.</Note>
      ) : gaps.length > 0 ? (
        <Card id="capacity" title="From capacity alerts">
          <CapacityGaps gaps={gaps} />
        </Card>
      ) : null}
      <TabLinks
        label="Which requisitions"
        tabs={[
          { id: "open", label: "Running", href: "/hiring" },
          {
            id: "closed",
            label: "Filled or cancelled",
            href: "/hiring?show=closed",
          },
        ]}
        current={closed ? "closed" : "open"}
      />
      {list === null ? (
        <Failed what="The requisitions" />
      ) : list.rows.length === 0 ? (
        <EmptyState
          title={closed ? "Nothing closed yet" : "No requisition is running"}
        >
          {closed
            ? "Filled and cancelled requisitions appear here."
            : "A Team Lead, Talent, the Business Head or the Founder raises one, and the Founder or the Business Head approves it."}
        </EmptyState>
      ) : (
        <>
          {list.cut ? <Note>Showing the newest {LIST_LIMIT}.</Note> : null}
          <RequisitionTable rows={list.rows} />
        </>
      )}
    </>
  );
}

async function CandidatesTab({
  requisition,
  view,
}: {
  requisition: string;
  view: string;
}) {
  const shown = view === "list" || view === "out" ? view : "board";
  const [list, requisitions] = await Promise.all([
    loadCandidates({
      requisition: requisition || null,
      out: shown === "out",
    }),
    loadRequisitions(false),
  ]);
  const href = (id: string) =>
    `/hiring?tab=candidates&view=${id}${requisition ? `&requisition=${requisition}` : ""}`;
  const now = new Date();
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <TabLinks
          label="How to show candidates"
          tabs={[
            { id: "board", label: "Board", href: href("board") },
            { id: "list", label: "List", href: href("list") },
            { id: "out", label: "Rejected or withdrawn", href: href("out") },
          ]}
          current={shown}
        />
        <form
          action="/hiring"
          method="get"
          aria-label="Choose a requisition"
          className="flex w-full flex-wrap items-end gap-3 sm:w-auto"
        >
          <input type="hidden" name="tab" value="candidates" />
          <input type="hidden" name="view" value={shown} />
          <label className="flex w-full min-w-0 flex-col gap-1 text-sm font-medium sm:w-64">
            Requisition
            <FormSelect
              name="requisition"
              defaultValue={requisition}
              className={`${INPUT} w-full font-normal`}
            >
              <option value="">Every requisition</option>
              {(requisitions?.rows ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.role_title}
                  {r.department ? ` (${r.department.name})` : ""}
                </option>
              ))}
              {requisition &&
              !requisitions?.rows.some((r) => r.id === requisition) ? (
                <option value={requisition}>The one you came from</option>
              ) : null}
            </FormSelect>
          </label>
          <Button type="submit" variant="outline">
            Show
          </Button>
        </form>
      </div>
      <Note>
        Candidates are private: keep their names out of remarks on this page,
        which every Team Lead reads.
      </Note>
      {list === null ? (
        <Failed what="The candidates" />
      ) : list.rows.length === 0 ? (
        <EmptyState
          title={shown === "out" ? "Nobody is out" : "No candidates in process"}
        >
          Candidates are added on an approved requisition.
        </EmptyState>
      ) : (
        <>
          {list.cut ? (
            <Note>
              Showing the {LIST_LIMIT} who moved last. Choose a requisition to
              see the others.
            </Note>
          ) : null}
          {shown === "board" ? (
            <CandidateBoard rows={list.rows} now={now} />
          ) : (
            <CandidateTable rows={list.rows} now={now} />
          )}
        </>
      )}
    </>
  );
}

async function InterviewsTab({ all }: { all: boolean }) {
  const me = await requireMe();
  const interviews = await loadInterviews();
  const rows = (interviews ?? []).filter((i) => all || isMine(i, me.person.id));
  const owed = (interviews ?? []).filter(
    (i) =>
      owesFeedback(i, me.person.id) &&
      i.starts_at !== null &&
      Date.parse(i.starts_at) <= new Date().getTime(),
  ).length;
  return (
    <>
      <TabLinks
        label="Whose interviews"
        tabs={[
          { id: "mine", label: "Mine", href: "/hiring?tab=interviews" },
          { id: "all", label: "All", href: "/hiring?tab=interviews&who=all" },
        ]}
        current={all ? "all" : "mine"}
      />
      {owed > 0 ? (
        <p role="status" className="text-status-attention text-sm font-medium">
          {owed === 1
            ? "1 interview waits for your feedback."
            : `${owed} interviews wait for your feedback.`}
        </p>
      ) : null}
      {interviews === null ? (
        <Failed what="The interviews" />
      ) : rows.length === 0 ? (
        <EmptyState title={all ? "No interviews" : "No interviews of yours"}>
          Interviews of the last 90 days and ahead appear here. They are booked
          on the candidate&apos;s page.
        </EmptyState>
      ) : (
        <InterviewTable rows={rows} />
      )}
    </>
  );
}
