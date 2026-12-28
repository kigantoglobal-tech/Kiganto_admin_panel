import Link from "next/link";
import type { ReactNode } from "react";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { BarLine } from "@/components/data/Bar";
import { CardGrid } from "@/components/data/Cols";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { pillClass } from "@/components/data/pill";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { Card } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatTime, istDateKey } from "@/lib/format";
import { cn } from "@/lib/utils";
import { accountLabel, type Post } from "../_lib/data";
import {
  type CalendarRange,
  daysOf,
  isOverdue,
  type MonthPlan,
  type NextStep,
  qcSkipped,
} from "../_lib/model";
import { StepForm } from "./forms";

const BASE = "/agency/content";
export const LEDE =
  "Every brand's calendar in one place. A post is checked here before it goes to the client, is scheduled and goes out.";

export function ContentNoAccess() {
  return (
    <Page>
      <PageHead title="Social media" lede={LEDE} />
      <NoAccess />
    </Page>
  );
}

/** The tabs of the content pages; the current one is not a link to itself for a screen reader. */
export function ContentNav({
  current,
}: {
  current: "calendar" | "accounts" | "checklists";
}) {
  const pages = [
    ["calendar", "Calendar", BASE],
    ["accounts", "Social accounts", `${BASE}/accounts`],
    ["checklists", "QC checklists", `${BASE}/checklists`],
  ] as const;
  return (
    <nav aria-label="Content pages" className="flex flex-wrap gap-1">
      {pages.map(([id, label, href]) => (
        <Link
          key={id}
          href={href}
          aria-current={id === current ? "page" : undefined}
          className={pillClass(id === current)}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function PostBadge({ post }: { post: { id: string; title: string } }) {
  return (
    <span className="inline-flex">
      <ThreadBadge
        recordType="content_item"
        recordId={post.id}
        label={post.title}
        startPageKey="content"
        goTo={`${BASE}/${post.id}`}
        place="Content calendar"
        follows
      />
    </span>
  );
}

/** What a reader has to notice about a post; the word is always there, not only the colour. */
export function PostNote({ post, now }: { post: Post; now: Date }) {
  if (qcSkipped(post))
    return (
      <span className="text-status-critical text-xs font-medium">
        {post.published_at ? "Live without QC" : "Scheduled without QC"}
      </span>
    );
  if (isOverdue(post, now))
    return (
      <span className="text-status-attention text-xs font-medium">
        Not out yet
      </span>
    );
  return null;
}

const dayName = (day: string) => formatDate(`${day}T12:00:00+05:30`);
const byDay = (posts: Post[]) => {
  const days = new Map<string, Post[]>();
  for (const post of posts) {
    const day = istDateKey(post.planned_publish_at);
    days.set(day, [...(days.get(day) ?? []), post]);
  }
  return days;
};

/** What stands under the brand of a post: where it goes out, and its working title. */
function PostLine({ post }: { post: Post }) {
  return (
    <p className="text-muted-foreground text-[13px] wrap-anywhere">
      {[
        post.account
          ? enumLabel("social_platform", post.account.platform)
          : null,
        enumLabel("content_format", post.format),
      ]
        .filter(Boolean)
        .join(" ")}
      {" · "}
      <Link
        href={`${BASE}/${post.id}`}
        className="text-foreground underline underline-offset-4"
      >
        {post.title}
      </Link>
    </p>
  );
}

function PostEntry({
  post,
  alerts,
  step,
  now,
  date = false,
}: {
  post: Post;
  alerts: Map<string, AlertBadgeCount>;
  step: NextStep;
  now: Date;
  /** Say the day too: the card is not about one day. */
  date?: boolean;
}) {
  return (
    <li
      data-post={post.id}
      className="group/badge flex min-w-0 flex-col gap-1.5 py-2.5 text-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 wrap-anywhere">
          <span className="text-muted-foreground text-[13px]">
            {date ? `${dayName(istDateKey(post.planned_publish_at))}, ` : ""}
            {formatTime(post.planned_publish_at)}
          </span>{" "}
          <span className="font-medium">
            {brandText(post.brand_id, post.brand?.name ?? null)}
          </span>
        </span>
        <StatusChip enumName="content_status" value={post.status} />
      </div>
      <PostLine post={post} />
      <div className="flex flex-wrap items-center gap-2">
        {step === null ? null : "move" in step ? (
          <StepForm
            // A post that moved on is another form: the answer of the last one is gone.
            key={post.status}
            id={post.id}
            title={post.title}
            from={post.status}
            to={step.move}
          />
        ) : (
          <Link
            href={`${BASE}/${post.id}#${step.hash}`}
            aria-label={`${step.open}: ${post.title}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {step.open}
          </Link>
        )}
        <PostNote post={post} now={now} />
        <PostBadge post={post} />
        <AlertBadge label={post.title} count={alerts.get(post.id)} />
      </div>
    </li>
  );
}

/** The first view (prototype P:1375): what is late, then a card for each day that has posts. */
export function DayCards({
  late,
  posts,
  alerts,
  steps,
  today,
  now,
  lateLimit,
}: {
  late: Post[];
  posts: Post[];
  alerts: Map<string, AlertBadgeCount>;
  steps: ReadonlyMap<string, NextStep>;
  today: string;
  now: Date;
  lateLimit: number;
}) {
  const entry = (post: Post, date = false) => (
    <PostEntry
      key={post.id}
      post={post}
      alerts={alerts}
      step={steps.get(post.id) ?? null}
      now={now}
      date={date}
    />
  );
  return (
    <div className="flex flex-col gap-4">
      {late.length > 0 ? (
        <Card tight className="gap-0">
          <h3 className="pt-3 text-base font-semibold">
            Planned earlier, not out yet
          </h3>
          <ul
            aria-label="Late posts"
            className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3"
          >
            {late.map((post) => entry(post, true))}
          </ul>
          {late.length >= lateLimit ? (
            <p className="text-muted-foreground pb-2 text-xs" role="status">
              Showing the {lateLimit} that wait longest. Month and List have the
              others.
            </p>
          ) : null}
        </Card>
      ) : null}
      {posts.length > 0 ? (
        <CardGrid label="Posts by day" size="wide">
          {[...byDay(posts)].map(([day, list]) => (
            <Card key={day} tight className="gap-0">
              <h3 className="pt-3 text-base font-semibold">
                {dayName(day)}
                {day === today ? " · Today" : ""}
              </h3>
              <ul className="flex flex-col divide-y">
                {list.map((post) => entry(post))}
              </ul>
            </Card>
          ))}
        </CardGrid>
      ) : null}
    </div>
  );
}

/** Rows of the block that are open from the start. */
const PLANS_SHOWN = 10;

/** One brand of "This month, planned against published" (prototype P:1372). */
function PlanRow({ plan }: { plan: MonthPlan }) {
  const { planned, published, toPlan } = plan;
  const name = brandText(plan.brand_id, plan.brand?.name ?? null);
  const facts = [
    planned === null ? "No plan recorded" : null,
    plan.behind ? "Behind plan" : null,
    `${plan.scheduled} scheduled`,
    plan.inWork > 0 ? `${plan.inWork} in work` : null,
    toPlan === null
      ? null
      : toPlan > 0
        ? `${toPlan} still to plan`
        : "fully planned",
    plan.unlinked > 0 ? `${plan.unlinked} out but on no SOW line` : null,
    plan.from === "accounts" ? "plan of the social accounts" : null,
    plan.accountsWithout > 0
      ? `${plan.accountsWithout} ${plan.accountsWithout === 1 ? "account" : "accounts"} without a plan`
      : null,
  ].filter(Boolean);
  return (
    <li data-plan={plan.brand_id}>
      <BarLine
        label={
          plan.brand ? (
            <Link
              href={`/brands/${plan.brand.slug}?tab=content`}
              className="text-link wrap-anywhere underline-offset-4 hover:underline"
            >
              {name}
            </Link>
          ) : (
            name
          )
        }
        percent={
          planned === null || planned === 0 || published === null
            ? null
            : (published / planned) * 100
        }
        tone={plan.behind ? "attention" : "accent"}
        text={
          published === null
            ? `Not counted yet, plan ${planned}`
            : planned === null
              ? `${published} out`
              : `${published}/${planned}`
        }
      />
      <p className="text-muted-foreground pb-1.5 text-[13px]">
        {facts.join(" · ")}
      </p>
    </li>
  );
}

export function MonthPlans({ plans }: { plans: MonthPlan[] | null }) {
  if (plans === null)
    return (
      <p role="alert" className="text-sm">
        The plans could not be loaded. Reload the page to try again.
      </p>
    );
  if (plans.length === 0)
    return (
      <p className="text-muted-foreground text-sm">
        No brand has a plan, a social account or a post this month.
      </p>
    );
  const rest = plans.slice(PLANS_SHOWN);
  const list = (rows: MonthPlan[], label: string) => (
    <ul aria-label={label}>
      {rows.map((plan) => (
        <PlanRow key={plan.brand_id} plan={plan} />
      ))}
    </ul>
  );
  return (
    <>
      {list(plans.slice(0, PLANS_SHOWN), "Planned against published")}
      {rest.length > 0 ? (
        <details>
          <summary className="text-link cursor-pointer text-sm underline-offset-4 hover:underline">
            {rest.length} more
          </summary>
          <div className="mt-2">{list(rest, "The other brands")}</div>
        </details>
      ) : null}
      <p className="text-muted-foreground text-xs">
        The plan is the SOW&apos;s, and what is counted on its lines. A brand
        without posts in its SOW has the monthly plan of its social accounts.
      </p>
    </>
  );
}

/** Month or week as a table of days, from Monday. On a phone the page shows DayList instead. */
export function CalendarGrid({
  posts,
  alerts,
  range,
  today,
  now,
}: {
  posts: Post[];
  alerts: Map<string, AlertBadgeCount>;
  range: CalendarRange;
  today: string;
  now: Date;
}) {
  const days = daysOf(range);
  const found = byDay(posts);
  const weeks = Array.from({ length: days.length / 7 }, (_, i) =>
    days.slice(i * 7, i * 7 + 7),
  );
  return (
    <ScrollRegion
      label={range.view === "week" ? "Posts this week" : "Posts this month"}
      className="bg-card hidden rounded-xl border md:block"
    >
      <table
        data-plain=""
        className="w-full table-fixed text-[13px]"
        aria-label={
          range.view === "week" ? "Posts this week" : "Posts this month"
        }
      >
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => (
              <th key={name} scope="col" className="px-2 py-1.5 font-medium">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]} className="border-t align-top">
              {week.map((day) => (
                <td
                  key={day}
                  data-day={day}
                  className={cn(
                    "h-24 border-l p-1.5 first:border-l-0",
                    range.view === "month" &&
                      day.slice(0, 7) !== range.month &&
                      "bg-muted/30",
                  )}
                >
                  <p
                    className={cn(
                      "text-xs tabular-nums",
                      day === today ? "font-semibold" : "text-muted-foreground",
                    )}
                  >
                    <span aria-hidden="true">{Number(day.slice(8))}</span>
                    <span className="sr-only">{dayName(day)}</span>
                    {day === today ? " today" : ""}
                  </p>
                  <ul className="mt-1 flex flex-col gap-1">
                    {(found.get(day) ?? []).map((post) => (
                      <li
                        key={post.id}
                        className="group/badge bg-card flex flex-col rounded-md border px-1.5 py-1"
                      >
                        <Link
                          href={`${BASE}/${post.id}`}
                          className="font-medium wrap-anywhere underline-offset-4 hover:underline"
                        >
                          {post.title}
                        </Link>
                        <span className="text-muted-foreground text-xs wrap-anywhere">
                          {formatTime(post.planned_publish_at)},{" "}
                          {enumLabel("content_status", post.status)}
                        </span>
                        <PostNote post={post} now={now} />
                        <span className="flex flex-wrap items-center gap-1">
                          <PostBadge post={post} />
                          <AlertBadge
                            label={post.title}
                            count={alerts.get(post.id)}
                          />
                        </span>
                      </li>
                    ))}
                  </ul>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

/** Day by day: the list view, a phone's calendar, and the brand's Content tab. */
export function DayList({
  posts,
  alerts,
  now,
  brand = true,
  className,
}: {
  posts: Post[];
  alerts: Map<string, AlertBadgeCount>;
  now: Date;
  /** Name the brand of each post. */
  brand?: boolean;
  className?: string;
}) {
  return (
    <ol
      aria-label="Posts by day"
      className={cn("flex flex-col gap-4", className)}
    >
      {[...byDay(posts)].map(([day, list]) => (
        <li key={day} className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{dayName(day)}</h3>
          <ul className="bg-card flex flex-col divide-y rounded-xl border">
            {list.map((post) => (
              <li
                key={post.id}
                data-post={post.id}
                className="group/badge flex flex-col gap-1 px-3 py-2 text-[13px]"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`${BASE}/${post.id}`}
                    className="min-w-0 font-medium wrap-anywhere underline-offset-4 hover:underline"
                  >
                    {post.title}
                  </Link>
                  <StatusChip enumName="content_status" value={post.status} />
                  <PostNote post={post} now={now} />
                  <PostBadge post={post} />
                  <AlertBadge label={post.title} count={alerts.get(post.id)} />
                </span>
                <span className="text-muted-foreground wrap-anywhere">
                  {[
                    formatTime(post.planned_publish_at),
                    brand
                      ? brandText(post.brand_id, post.brand?.name ?? null)
                      : null,
                    enumLabel("content_format", post.format),
                    post.account ? accountLabel(post.account) : "No account",
                    post.owner?.name ?? "Owner hidden",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

/** Text from people and platforms: shown as text, its line breaks kept, long words broken. */
export function PlainText({ children }: { children: ReactNode }) {
  return (
    <p className="max-w-2xl text-sm wrap-anywhere whitespace-pre-line">
      {children}
    </p>
  );
}
