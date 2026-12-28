import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { Card, TabLinks } from "@/app/(app)/people/_components/PeopleParts";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterBar } from "@/components/data/FilterBar";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { SaidArea } from "@/components/forms/SaidArea";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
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
  isClosed,
  isMine,
  owesFeedback,
  raisesRequisitions,
} from "./_lib/model";

export const metadata: Metadata = { title: "Hiring · Kiganto OS" };

const TABS = [
  { id: "requisitions", label: "Requisitions", href: "/hiring" },
  {
    id: "candidates",
    label: "Candidate board",
    href: "/hiring?tab=candidates",
  },
  { id: "interviews", label: "Interviews", href: "/hiring?tab=interviews" },
] as const;

/**
 * /hiring (P4-T07, docs/02 F21, docs/09 §4): requisitions with how many people
 * are at which step and the candidates under them (P:1479-1482), the board, and
 * interviews. For the roles docs/04 §3 names; the database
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
    <Page>
      <PageHead
        above={allowed ? <PageBar pageKey="hiring" /> : null}
        title="Hiring"
        lede="Requests to hire, the people in process, their interviews and offers."
        actions={
          raisesRequisitions(me.role) ? (
            <Link href="/hiring/new" className={buttonVariants()}>
              <Plus aria-hidden="true" />
              Raise a requisition
            </Link>
          ) : null
        }
      >
        {allowed ? (
          <TabLinks label="Hiring tabs" tabs={TABS} current={tab} />
        ) : null}
      </PageHead>
      {allowed ? (
        <>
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
    </Page>
  );
}

function Failed({ what }: { what: string }) {
  return (
    <ErrorState
      description={`${what} could not be loaded. Nothing was changed. Try again in a moment.`}
    />
  );
}

const PRIVATE =
  "Candidates are private: keep their names out of remarks on this page, which every Team Lead reads.";

async function RequisitionsTab({ closed }: { closed: boolean }) {
  const me = await requireMe();
  const [list, gaps, people] = await Promise.all([
    loadRequisitions(closed),
    closed ? [] : loadCapacityGaps(),
    closed ? null : loadCandidates({ requisition: null, out: false }),
  ]);
  const now = new Date();
  // Who joined on a requisition that is closed is done; the board still has them.
  const rows = (people?.rows ?? []).filter(
    (c) =>
      c.stage !== "joined" ||
      (c.requisition !== null && !isClosed(c.requisition.status)),
  );
  return (
    <>
      {gaps === null ? (
        <Note>The capacity alerts could not be loaded.</Note>
      ) : gaps.length > 0 ? (
        <Card id="capacity" title="From capacity alerts">
          <CapacityGaps gaps={gaps} />
        </Card>
      ) : null}
      <Section
        id="requisitions"
        title="Requisitions"
        card={false}
        action={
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
        }
      >
        {list === null ? (
          <Failed what="The requisitions" />
        ) : list.rows.length === 0 ? (
          <EmptyState
            headingLevel={3}
            title={closed ? "Nothing closed yet" : "No requisition is running"}
          >
            {closed
              ? "Filled and cancelled requisitions appear here."
              : "A Team Lead, Talent, the Business Head or the Founder raises one, and the Founder or the Business Head approves it."}
          </EmptyState>
        ) : (
          <>
            {list.cut ? <Note>Showing the newest {LIST_LIMIT}.</Note> : null}
            <RequisitionTable rows={list.rows} now={now} />
            <p className="text-muted-foreground text-[13px]">
              Screened counts as Sourced, submitted as Shortlisted, accepted as
              Offer. Rejected and withdrawn are not counted.
            </p>
          </>
        )}
      </Section>
      {closed ? null : (
        <Section
          id="candidates"
          title="Candidates"
          lede={PRIVATE}
          card={false}
          action={
            <Link
              href="/hiring?tab=candidates&view=out"
              className="text-link text-sm underline underline-offset-4"
            >
              Rejected or withdrawn
            </Link>
          }
        >
          <SaidArea place="hiring-candidates">
            {people === null ? (
              <Failed what="The candidates" />
            ) : rows.length === 0 ? (
              <EmptyState headingLevel={3} title="No candidates in process">
                Candidates are added on an approved requisition.
              </EmptyState>
            ) : (
              <>
                {people.cut ? <Cut /> : null}
                <CandidateTable rows={rows} now={now} viewer={me.role} />
              </>
            )}
          </SaidArea>
        </Section>
      )}
    </>
  );
}

function Cut() {
  return (
    <Note>
      Showing the {LIST_LIMIT} who moved last. Choose a requisition on the board
      to see the others.
    </Note>
  );
}

async function CandidatesTab({
  requisition,
  view,
}: {
  requisition: string;
  view: string;
}) {
  const me = await requireMe();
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
        <FilterBar
          action="/hiring"
          label="Choose a requisition"
          keep={{ tab: "candidates", view: shown }}
          filters={[
            {
              name: "requisition",
              label: "Requisition",
              all: "Every requisition",
              options: [
                ...(requisitions?.rows ?? []).map((r) => ({
                  id: r.id,
                  label: `${r.role_title}${r.department ? ` (${r.department.name})` : ""}`,
                })),
                ...(requisition &&
                !requisitions?.rows.some((r) => r.id === requisition)
                  ? [{ id: requisition, label: "The one you came from" }]
                  : []),
              ],
              value: requisition,
            },
          ]}
        />
      </div>
      <Note>{PRIVATE}</Note>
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
          {list.cut ? <Cut /> : null}
          {shown === "board" ? (
            <CandidateBoard rows={list.rows} now={now} />
          ) : (
            <SaidArea place="hiring-candidates">
              <CandidateTable rows={list.rows} now={now} viewer={me.role} />
            </SaidArea>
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
