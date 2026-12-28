import { ArrowDown, ArrowUp, ChevronRight, Minus, Users } from "lucide-react";
import Link from "next/link";
import { Bar } from "@/components/data/Bar";
import { Chip } from "@/components/data/Chip";
import { EmptyState } from "@/components/data/EmptyState";
import { Figure, Figures } from "@/components/data/Figures";
import { FilterBar } from "@/components/data/FilterBar";
import { Section } from "@/components/data/Section";
import { SortHead } from "@/components/data/SortHead";
import { Table, Td } from "@/components/data/Table";
import { roleLabel } from "@/lib/enums";
import { formatDate, istDateKey } from "@/lib/format";
import { type Sort, sortText } from "@/lib/sort";
import { cn } from "@/lib/utils";
import {
  type Column,
  columnsOf,
  departmentsOf,
  figuresOf,
  lacksText,
  percentText,
  type PersonScore,
  type PersonWork,
  rate,
  reviewText,
  ruleText,
  scoreFigures,
  type Scores,
  sortPeople,
  TODAY,
  trendOf,
} from "../_lib/performance";

export interface PerformanceView {
  department: string | null;
  sort: Sort<Column>;
  /** Whose scorecard is open under the row. */
  open: string | null;
}

function address(view: PerformanceView, over: Partial<PerformanceView> = {}) {
  const next = { ...view, ...over };
  const query = new URLSearchParams();
  if (next.department) query.set("department_of", next.department);
  query.set("sort", sortText(next.sort));
  if (next.open) query.set("open", next.open);
  return `/kpis?${query}`;
}

/**
 * Everybody in the viewer's scope in one table (docs/02 F19, as V.perf of the
 * prototype). `scores` is null for everybody but the Founder, the Business
 * Head and HR: then there is no score, average, trend, order or note about
 * one anywhere on the page, and no rate it is made of, which the database does
 * not give either. `detail` is the open person's scorecard.
 */
export function Performance({
  people: all,
  scores,
  view,
  detail,
}: {
  people: readonly PersonWork[];
  scores: Scores | null;
  view: PerformanceView;
  detail: React.ReactNode;
}) {
  const departments = departmentsOf(all);
  const listed = view.department
    ? all.filter((p) => p.department_id === view.department)
    : all;
  const byId = new Map((scores?.people ?? []).map((s) => [s.id, s]));
  const people = sortPeople(listed, view.sort, byId);
  const numbers = figuresOf(listed);
  const score = scores ? scoreFigures(listed, scores) : null;
  const counted = listed.find((p) => p.from_day && p.to_day);
  const today = istDateKey(new Date());
  const href = (sort: string) =>
    address(view, {
      sort: {
        key: sort.replace(/^-/, "") as Column,
        down: sort.startsWith("-"),
      },
    });
  const head = (column: Column, label: string, num = false) => (
    <SortHead
      label={label}
      column={column}
      sort={view.sort}
      href={href}
      num={num}
    />
  );
  const columns = columnsOf(scores).length;
  return (
    <>
      <Figures label="Performance in numbers">
        <Figure value={numbers.people} label="People" countKey="people" />
        {score ? (
          <Figure
            {...(score.average === null
              ? { words: "No score yet" }
              : { value: score.average })}
            label="Average score"
            note={
              score.average !== null && score.scored < listed.length
                ? `of ${score.scored} with a score`
                : null
            }
            countKey="average-score"
          />
        ) : null}
        {score ? (
          <Figure
            {...(numbers.onTime === null
              ? { words: "Nothing due" }
              : { value: percentText(numbers.onTime) })}
            label="On-time delivery"
            countKey="on-time"
          />
        ) : (
          <>
            <Figure
              {...(numbers.open === null
                ? { words: "Not visible to you" }
                : { value: numbers.open })}
              label="Open tasks"
              countKey="open-tasks"
            />
            <Figure
              {...(numbers.overdue === null
                ? { words: "Not visible to you" }
                : { value: numbers.overdue })}
              label="Overdue now"
              tone="critical"
              countKey="overdue-tasks"
            />
          </>
        )}
        <Figure
          value={numbers.updatedToday}
          label="Updated today"
          note={
            numbers.missingToday > 0 ? `${numbers.missingToday} to come` : null
          }
          countKey="updated-today"
        />
        {score && scores ? (
          <Figure
            value={score.low}
            label={`Below ${scores.rule.low}`}
            tone="critical"
            countKey="low-score"
          />
        ) : null}
        <Figure
          value={numbers.reviewsDue}
          label="Reviews due"
          countKey="reviews-due"
        />
      </Figures>
      <Section
        id="performance"
        title="Scorecards"
        card={false}
        lede={
          scores
            ? "Open a person for their full scorecard."
            : "How somebody does in their KPIs stands on their own scorecard: open a person to see it."
        }
      >
        {departments.length > 1 ? (
          <FilterBar
            action="/kpis"
            label="Filter the people"
            keep={{ sort: sortText(view.sort) }}
            filters={[
              {
                name: "department_of",
                label: "Department",
                all: "All departments",
                options: departments,
                value: view.department,
              },
            ]}
            found={`${people.length} ${people.length === 1 ? "person" : "people"}`}
          />
        ) : null}
        {people.length === 0 ? (
          <EmptyState title="Nobody here" icon={Users} headingLevel={3}>
            Nobody in your scope works in this department.
          </EmptyState>
        ) : (
          <Table label="People and their work" stack>
            <thead>
              <tr>
                {head("name", "Person")}
                {scores ? head("score", "Score") : null}
                {scores ? (
                  <>
                    {head("closure", "Task closure", true)}
                    {head("on_time", "On time", true)}
                    {head("updates", "Daily updates", true)}
                    {head("quality", "Quality", true)}
                  </>
                ) : (
                  head("open", "Open tasks", true)
                )}
                {head("overdue", "Overdue now", true)}
                {scores ? null : head("today", "Today's update")}
                {head("review", "Review")}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const isOpen = view.open === p.person_id;
                const review = reviewText(p, today);
                return [
                  <tr
                    key={p.person_id}
                    id={`person-${p.person_id}`}
                    data-person-row={p.person_id}
                  >
                    <Td l="Person">
                      <Link
                        href={`${address(view, { open: isOpen ? null : p.person_id })}#person-${p.person_id}`}
                        scroll={false}
                        aria-expanded={isOpen}
                        className="inline-flex items-center gap-1 font-medium hover:underline"
                      >
                        <ChevronRight
                          aria-hidden="true"
                          className={cn(
                            "text-muted-foreground size-4 shrink-0 transition-transform",
                            isOpen && "rotate-90",
                          )}
                        />
                        {p.name}
                      </Link>
                      <div className="text-muted-foreground pl-5 text-[13px]">
                        {roleLabel(p.role)}
                        {p.department ? ` · ${p.department}` : ""}
                      </div>
                      {p.unknown ? (
                        <div className="text-muted-foreground pl-5 text-[13px]">
                          Data incomplete: {p.unknown} without a time left out
                        </div>
                      ) : null}
                    </Td>
                    {scores ? (
                      <Td l="Score" className="min-w-32">
                        <ScoreCell
                          score={byId.get(p.person_id)}
                          low={scores.rule.low}
                        />
                      </Td>
                    ) : null}
                    {!scores ? (
                      <Td l="Open tasks" num>
                        <Tasks count={p.open_now} />
                      </Td>
                    ) : byId.has(p.person_id) ? (
                      <Rates p={p} />
                    ) : (
                      // The rates are what the score is made of.
                      [
                        "Task closure",
                        "On time",
                        "Daily updates",
                        "Quality",
                      ].map((label) => (
                        <Td key={label} l={label} num>
                          <Words>Not shown to you</Words>
                        </Td>
                      ))
                    )}
                    <Td
                      l="Overdue now"
                      num
                      className={
                        p.overdue_now
                          ? "text-status-critical font-medium"
                          : undefined
                      }
                    >
                      <Tasks count={p.overdue_now} />
                    </Td>
                    {scores ? null : (
                      <Td l="Today's update">
                        <Chip tone={TODAY[p.update_today].tone}>
                          {TODAY[p.update_today].label}
                        </Chip>
                      </Td>
                    )}
                    <Td l="Review">
                      {p.review_state === "draft" &&
                      p.review_is_mine &&
                      p.review_id ? (
                        <Link
                          href={`/people/${p.person_id}?tab=reviews&review=${p.review_id}`}
                          aria-label={`Write review of ${p.name}, ${review.label}`}
                          className="text-link font-medium underline underline-offset-4"
                        >
                          Write review
                        </Link>
                      ) : (
                        <Chip tone={review.tone}>{review.label}</Chip>
                      )}
                    </Td>
                  </tr>,
                  isOpen ? (
                    <tr key={`${p.person_id}-open`} data-person-open="">
                      <td colSpan={columns}>
                        <div className="flex min-w-0 flex-col gap-4 py-2">
                          <p className="text-muted-foreground text-[13px]">
                            {p.open_now === null
                              ? "Open tasks: not visible to you"
                              : `${p.open_now} open ${p.open_now === 1 ? "task" : "tasks"}`}{" "}
                            ·{" "}
                            {p.manager
                              ? `manager ${p.manager}`
                              : "no manager set"}
                          </p>
                          {detail}
                        </div>
                      </td>
                    </tr>
                  ) : null,
                ];
              })}
            </tbody>
          </Table>
        )}
        <div className="text-muted-foreground flex max-w-[80ch] flex-col gap-1.5 text-[13px]">
          <p>
            {!scores
              ? null
              : `${
                  counted
                    ? `The rates cover the 30 days from ${formatDate(counted.from_day)} to ${formatDate(counted.to_day)} and are worked out every night at 1:00 am.`
                    : "The rates are worked out every night at 1:00 am."
                } Tasks and updates that fell due on leave, a day off or a holiday, or before somebody joined, are not counted. `}
            Overdue tasks, updates of today and reviews are as they are now.
          </p>
          {scores ? (
            <p>
              {ruleText(scores.rule)} The arrow compares it with the 30 days
              before. Only the Founder, the Business Head and HR see scores, and
              nobody types one in.
            </p>
          ) : null}
        </div>
      </Section>
    </>
  );
}

/** A number of tasks, or that the viewer does not read this person's work (docs/04 §3). */
function Tasks({ count }: { count: number | null }) {
  return count === null ? (
    <>
      — <Words>not visible to you</Words>
    </>
  ) : (
    count
  );
}

/** The four rates the score is made of. */
function Rates({ p }: { p: PersonWork }) {
  return (
    <>
      <Td l="Task closure" num className="whitespace-nowrap">
        <Rate num={p.closure_num} den={p.closure_den} none="None due" />
      </Td>
      <Td l="On time" num className="whitespace-nowrap">
        <Rate num={p.on_time_num} den={p.tasks_due} none="None due" />
      </Td>
      <Td l="Daily updates" num>
        {p.updates_den ? (
          `${p.updates_num} of ${p.updates_den}`
        ) : (
          <Words>
            {p.updates_den === null
              ? "Not counted yet"
              : p.owes_updates
                ? "None due"
                : "Not asked"}
          </Words>
        )}
      </Td>
      <Td l="Quality" num className="whitespace-nowrap">
        <Rate num={p.quality_num} den={p.quality_den} none="No reviews" />
      </Td>
    </>
  );
}

const Words = ({ children }: { children: React.ReactNode }) => (
  <span className="text-muted-foreground text-[13px]">{children}</span>
);

function Rate({
  num,
  den,
  none,
}: {
  num: number | null;
  den: number | null;
  /** What to say when nothing was due: never 0% (G-10). */
  none: string;
}) {
  const value = rate(num, den);
  return value === null ? (
    <Words>{den === null ? "Not counted yet" : none}</Words>
  ) : (
    percentText(value)
  );
}

const WAY = { up: ArrowUp, down: ArrowDown, same: Minus } as const;

function ScoreCell({
  score,
  low,
}: {
  score: PersonScore | undefined;
  low: number;
}) {
  // HR reads no score of HR or of the Business Head, the Business Head none of another one.
  if (!score) return <Words>Not shown to you</Words>;
  if (score.score === null)
    return (
      <>
        <span className="font-medium">No score yet</span>
        <div className="text-muted-foreground text-[13px]">
          {lacksText(score.lacks)}
        </div>
      </>
    );
  const trend = trendOf(score);
  const Icon = trend ? WAY[trend.way] : null;
  return (
    <>
      <span className="text-lg font-semibold tabular-nums">{score.score}</span>
      {trend && Icon ? (
        <span
          className={cn(
            "ml-2 inline-flex items-center gap-0.5 text-[13px]",
            trend.way === "up" && "text-status-ok",
            trend.way === "down" && "text-status-critical",
            trend.way === "same" && "text-muted-foreground",
          )}
        >
          <Icon aria-hidden="true" className="size-3.5" />
          {trend.text}
        </span>
      ) : null}
      <Bar
        percent={score.score}
        tone={score.score < low ? "attention" : "accent"}
        className="mt-1"
      />
    </>
  );
}
