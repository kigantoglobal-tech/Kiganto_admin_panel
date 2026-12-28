import Link from "next/link";
import type { ReactNode } from "react";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { NoAccess } from "@/components/data/NoAccess";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatTime, istDateKey } from "@/lib/format";
import { cn } from "@/lib/utils";
import { accountLabel, type Post } from "../_lib/data";
import {
  type CalendarRange,
  daysOf,
  isOverdue,
  qcSkipped,
} from "../_lib/model";

const BASE = "/agency/content";

export function ContentNoAccess() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Content calendar</h1>
      <NoAccess />
    </div>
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
    <nav aria-label="Content pages" className="flex flex-wrap gap-x-4 gap-y-1">
      {pages.map(([id, label, href]) => (
        <Link
          key={id}
          href={href}
          aria-current={id === current ? "page" : undefined}
          className={cn(
            "py-1 text-sm underline-offset-4",
            id === current
              ? "font-semibold underline"
              : "text-link hover:underline",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function PostBadge({ post }: { post: { id: string; title: string } }) {
  return (
    <span className="group/badge inline-flex">
      <ThreadBadge
        recordType="content_item"
        recordId={post.id}
        label={post.title}
        startPageKey="content"
        goTo={`${BASE}/${post.id}`}
        place="Content calendar"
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
      className="hidden rounded-xl border md:block"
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
                        className="bg-card flex flex-col rounded-md border px-1.5 py-1"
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
          <h2 className="text-sm font-semibold">{dayName(day)}</h2>
          <ul className="flex flex-col divide-y rounded-xl border">
            {list.map((post) => (
              <li
                key={post.id}
                data-post={post.id}
                className="flex flex-col gap-1 px-3 py-2 text-[13px]"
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
