import { CircleCheck, Scale } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card, Section } from "@/components/data/Section";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { buttonVariants } from "@/components/ui/button";
import { enumLabel } from "@/lib/enums";
import { requireMe } from "@/lib/auth/require-me";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { TaskTable } from "@/app/(app)/tasks/_components/TaskList";
import { TaskOpened } from "@/app/(app)/tasks/_components/TaskOpened";
import { tasksAccess } from "@/app/(app)/tasks/_lib/access";
import {
  LIST_LIMIT,
  loadFormOptions,
  loadTaskList,
} from "@/app/(app)/tasks/_lib/data";
import { keyIn } from "@/app/(app)/tasks/_lib/list";
import { loadOpenedTask } from "@/app/(app)/tasks/_lib/opened";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { DecideForm, DecisionRaiseForm } from "./_components/DecisionForms";
import { DecisionTable } from "./_components/DecisionTable";
import {
  DECISION_LIMIT,
  type DecisionFilters,
  type DecisionStatusFilter,
  decisionsAccess,
  loadDeciders,
  loadDecision,
  loadDecisionRemarkKeys,
  loadDecisions,
} from "./_lib/data";
import {
  istToday,
  loadRecordAlerts,
  one,
  type SearchParams,
  UUID,
} from "./_lib/registers";

export const metadata: Metadata = {
  title: "Reviews and decisions · Kiganto OS",
};

const LEDE =
  "Submitted work waits here until its reviewer accepts it or returns it. Decisions carry context, a decider, a needed-by date and the cost of delay.";

const STATUSES: readonly { id: DecisionStatusFilter; label: string }[] = [
  { id: "open", label: "Waiting" },
  { id: "decided", label: "Decided" },
  { id: "deferred", label: "Deferred" },
  { id: "cancelled", label: "Cancelled" },
  { id: "all", label: "All" },
];
const WHO: readonly { id: DecisionFilters["who"]; label: string }[] = [
  { id: "all", label: "Everyone's" },
  { id: "decider", label: "Waiting on me" },
  { id: "owner", label: "Raised by me" },
];

/** What is open on the page: the row of a task, or the form of a decision. */
interface Opened {
  open?: string | null;
  decide?: string | null;
}

function href(f: DecisionFilters, opened: Opened = {}) {
  const params = new URLSearchParams();
  if (f.status !== "open") params.set("status", f.status);
  if (f.who !== "all") params.set("who", f.who);
  if (opened.open) params.set("open", opened.open);
  if (opened.decide) params.set("decide", opened.decide);
  const q = params.toString();
  return q ? `/decisions?${q}` : "/decisions";
}

/**
 * /decisions, "Reviews and decisions" (docs/02 F8 and F22, docs/09 §4,
 * prototype P:1466-1470): the work that waits for a review, for who files
 * tasks; then the register of decisions, nearest needed-by date first; then
 * the form, for who raises them. RLS decides every row (the top reads all
 * decisions; a raiser reads their own).
 */
export default async function DecisionsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const access = decisionsAccess(me.role);
  if (access === "none") {
    return (
      <Page>
        <PageHead title="Reviews and decisions" lede={LEDE} />
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          The decision register is for Team Leads and above. Ask your team lead
          to raise a decision, or start a decision remark on the record.
        </NoAccess>
      </Page>
    );
  }
  const params = await searchParams;
  const filters: DecisionFilters = {
    status: STATUSES.find((s) => s.id === one(params.status))?.id ?? "open",
    who: WHO.find((s) => s.id === one(params.who))?.id ?? "all",
  };
  const openKey = keyIn(one(params.open));
  const asked = one(params.decide);
  const decideId =
    access === "decide" && asked && UUID.test(asked) ? asked : null;
  const reviews = tasksAccess(me.role) === "work";
  const today = istToday();
  const now = new Date();

  const [queue, opened, rows, form] = await Promise.all([
    reviews ? loadTaskList("team", "review", undefined, null, now) : [],
    reviews && openKey ? loadOpenedTask(openKey) : null,
    loadDecisions(filters),
    access === "raise"
      ? Promise.all([loadDeciders(), loadFormOptions()])
      : null,
  ]);
  const deciding = rows?.find((row) => row.id === decideId) ?? null;
  const [taskAlerts, alerts, remarks, elsewhere] = await Promise.all([
    loadAlertBadges(
      "task",
      (queue ?? []).map((row) => row.id),
    ),
    loadRecordAlerts(
      "decision",
      (rows ?? []).map((r) => r.id),
    ),
    loadDecisionRemarkKeys(rows ?? []),
    // Answered just now, so it left this list: say what became of it.
    decideId && rows && !deciding ? loadDecision(decideId) : null,
  ]);
  const found = opened?.state === "found" ? opened : null;
  const inQueue = Boolean(queue?.some((row) => row.key === found?.task.key));

  return (
    <Page>
      <PageHead
        above={<PageRemarksBar pageKey="reviews" className="mb-2 sm:ml-auto" />}
        title="Reviews and decisions"
        lede={LEDE}
      />

      {reviews ? (
        <Section
          id="reviews"
          title={
            queue
              ? `Waiting for review (${queue.length}${queue.length >= LIST_LIMIT ? "+" : ""})`
              : "Waiting for review"
          }
          action={
            <Link
              href="/tasks?view=team&show=review"
              className="text-link text-sm underline-offset-4 hover:underline"
            >
              Search and filter in Tasks
            </Link>
          }
          card={false}
        >
          {opened && !found ? (
            <p
              role="status"
              className="bg-card rounded-xl border px-4 py-3 text-sm"
            >
              {openKey}{" "}
              {opened.state === "missing"
                ? "is not a task that you can see."
                : "could not be loaded. Try again in a moment."}
            </p>
          ) : null}
          {found && !inQueue ? (
            <Card tight className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-muted-foreground text-sm">
                  {found.task.key} does not wait for a review now. It is{" "}
                  {enumLabel("task_status", found.task.status).toLowerCase()}.
                </p>
                <Link
                  href={href(filters)}
                  scroll={false}
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  Close
                </Link>
              </div>
              <TaskOpened opened={found} now={now} headingLevel={3} />
            </Card>
          ) : null}
          {queue === null ? (
            <ErrorState description="The work waiting for review could not be loaded. Try again in a moment." />
          ) : queue.length === 0 ? (
            <EmptyState
              title="Nothing is waiting for review"
              icon={CircleCheck}
              headingLevel={3}
            >
              Submitted tasks you can see show here until someone approves them
              or asks for changes.
            </EmptyState>
          ) : (
            <TaskTable
              rows={queue}
              alerts={taskAlerts}
              now={now}
              caption="Tasks waiting for review"
              openHref={(open) => href(filters, { open })}
              openKey={found?.task.key ?? null}
              opened={
                found && inQueue ? (
                  <TaskOpened opened={found} now={now} headingLevel={3} />
                ) : null
              }
            />
          )}
        </Section>
      ) : null}

      <Section
        id="decisions"
        title="Decisions register"
        action={
          access === "decide" ? (
            <Link
              href="/decisions/new"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Raise decision
            </Link>
          ) : undefined
        }
        card={false}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <nav aria-label="Decision status" className="flex flex-wrap gap-1">
            {STATUSES.map((s) => (
              <FilterLink
                key={s.id}
                href={href({ ...filters, status: s.id })}
                active={filters.status === s.id}
                scroll={false}
              >
                {s.label}
              </FilterLink>
            ))}
          </nav>
          <span
            aria-hidden="true"
            className="bg-border hidden h-5 w-px sm:block"
          />
          <nav aria-label="Whose decisions" className="flex flex-wrap gap-1">
            {WHO.map((s) => (
              <FilterLink
                key={s.id}
                href={href({ ...filters, who: s.id })}
                active={filters.who === s.id}
                scroll={false}
              >
                {s.label}
              </FilterLink>
            ))}
          </nav>
        </div>
        {elsewhere && elsewhere !== "error" ? (
          <p
            role="status"
            className="bg-card rounded-xl border px-4 py-3 text-sm wrap-anywhere"
          >
            {enumLabel("decision_status", elsewhere.status)}:{" "}
            <Link
              href={`/decisions/${elsewhere.id}`}
              className="text-link underline underline-offset-4"
            >
              {elsewhere.title}
            </Link>
            . On its page you can change the answer
            {elsewhere.status === "decided"
              ? " and add a follow-up task."
              : "."}
          </p>
        ) : null}
        {rows === null ? (
          <ErrorState description="The decisions could not be loaded. Nothing that was saved is lost. Try again in a moment." />
        ) : rows.length === 0 ? (
          <EmptyState title="No decisions here" icon={Scale} headingLevel={3}>
            {access === "decide"
              ? "Decisions raised for the Founder or the Business Head show here, nearest needed-by date first."
              : "Decisions you raise show here until the Founder or the Business Head decides them."}
          </EmptyState>
        ) : (
          <>
            {rows.length >= DECISION_LIMIT ? (
              <p className="text-muted-foreground text-sm" role="status">
                Showing the first {DECISION_LIMIT} decisions. Narrow the filters
                to see the rest.
              </p>
            ) : null}
            <DecisionTable
              rows={rows}
              remarks={remarks}
              alerts={alerts}
              today={today}
              caption="Decisions"
              meId={me.person.id}
              decideHref={
                access === "decide"
                  ? (decide) => href(filters, { decide })
                  : undefined
              }
              decide={
                deciding
                  ? {
                      id: deciding.id,
                      form: (
                        <DecideForm
                          id={deciding.id}
                          current={{
                            status: deciding.status,
                            decision: deciding.decision,
                            required_by: deciding.required_by,
                            updated_at: deciding.updated_at,
                          }}
                        />
                      ),
                    }
                  : null
              }
            />
          </>
        )}
      </Section>

      {form ? (
        <Section id="raise" title="Raise a decision">
          {form[0] === null || form[1] === null ? (
            <p role="alert" className="text-sm">
              The form could not be loaded. Try again in a moment.
            </p>
          ) : form[0].length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No Founder or Business Head is set up yet, so there is nobody to
              decide. Ask the Portal Admin.
            </p>
          ) : (
            <DecisionRaiseForm deciders={form[0]} brands={form[1].brands} />
          )}
        </Section>
      ) : null}
    </Page>
  );
}
