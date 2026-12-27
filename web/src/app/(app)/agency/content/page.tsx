import { Images, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { Button, buttonVariants } from "@/components/ui/button";
import { SavedViews } from "@/components/views/SavedViews";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, ENUM_VALUES, isEnumValue } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  CalendarGrid,
  ContentNav,
  ContentNoAccess,
  DayList,
} from "./_components/parts";
import {
  type ContentFilters,
  loadOptions,
  loadPosts,
  POST_LIMIT,
} from "./_lib/data";
import {
  calendarRange,
  type CalendarRange,
  type CalendarView,
  contentAccess,
  isDay,
  STATUSES,
  writesContent,
} from "./_lib/model";

export const metadata: Metadata = { title: "Content calendar · Kiganto OS" };

const BASE = "/agency/content";
const VIEWS: readonly [CalendarView, string][] = [
  ["month", "Month"],
  ["week", "Week"],
  ["list", "List"],
];

function readFilters(
  params: Record<string, string | string[] | undefined>,
): ContentFilters {
  const id = (name: string) => {
    const value = one(params[name]);
    return value && UUID.test(value) ? value : null;
  };
  const platform = one(params.platform) ?? "";
  const status = one(params.status) ?? "";
  return {
    brand: id("brand"),
    account: id("account"),
    owner: id("owner"),
    platform: isEnumValue("social_platform", platform) ? platform : null,
    status: isEnumValue("content_status", status) ? status : null,
  };
}

const midday = (day: string) => `${day}T12:00:00+05:30`;
const monthName = (day: string) =>
  new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(midday(day)));
const title = (range: CalendarRange) =>
  range.view === "week"
    ? `${formatDate(midday(range.from))} to ${formatDate(midday(range.to))}`
    : monthName(`${range.month}-01`);

function Filter({
  name,
  label,
  all,
  options,
  value,
}: {
  name: string;
  label: string;
  all: string;
  options: Option[];
  value: string | null;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`filter-${name}`} className="text-xs font-medium">
        {label}
      </label>
      <select
        id={`filter-${name}`}
        name={name}
        defaultValue={value ?? ""}
        className={`${INPUT} max-w-48`}
      >
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * /agency/content (docs/02 F11, docs/09 §4): the posts by month, week or as a list. The view, the day and the filters
 * live in the URL, so a view can be shared and an alert can open the account it is about. RLS decides every row.
 */
export default async function ContentPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!contentAccess(me.role)) return <ContentNoAccess />;
  const params = await searchParams;
  const filters = readFilters(params);
  const today = istToday();
  const now = new Date();
  const asked = one(params.view);
  const view: CalendarView =
    asked === "week" || asked === "list" ? asked : "month";
  const day = one(params.day);
  const range = calendarRange(view, isDay(day) ? day : today);
  const [posts, options] = await Promise.all([
    loadPosts(filters, range),
    loadOptions(),
  ]);
  const alerts = posts
    ? await loadAlertBadges(
        "content_item",
        posts.map((post) => post.id),
      )
    : new Map();
  const filtered = Object.values(filters).some(Boolean);
  const writes = writesContent(me.role);

  const url = (change: Record<string, string | null>) => {
    const query = new URLSearchParams();
    const all = { view, day: isDay(day) ? day : null, ...filters, ...change };
    for (const [name, value] of Object.entries(all))
      if (value) query.set(name, value);
    return `${BASE}?${query}`;
  };
  const when =
    view === "week" ? "this week" : `in ${monthName(`${range.month}-01`)}`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Content calendar</h1>
        <div className="flex flex-wrap items-center gap-2">
          <PageRemarksBar pageKey="content" />
          <SavedViews page="content" />
          {writes ? (
            <Link
              href={`${BASE}/new${filters.brand ? `?brand=${filters.brand}` : ""}`}
              className={buttonVariants()}
            >
              <Plus aria-hidden="true" />
              New post
            </Link>
          ) : null}
        </div>
      </div>
      <ContentNav current="calendar" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title(range)}</h2>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <nav aria-label="Other days" className="flex gap-3">
            {(
              [
                ["Previous", range.previous],
                ["Today", null],
                ["Next", range.next],
              ] as const
            ).map(([label, to]) => (
              <Link
                key={label}
                href={url({ day: to })}
                aria-label={
                  to === null
                    ? "Today"
                    : `${label} ${view === "week" ? "week" : "month"}`
                }
                className="text-link py-1 underline-offset-4 hover:underline"
              >
                {label}
              </Link>
            ))}
          </nav>
          <nav aria-label="View" className="flex gap-3">
            {VIEWS.map(([id, label]) => (
              <Link
                key={id}
                href={url({ view: id })}
                aria-current={id === view ? "page" : undefined}
                className={cn(
                  "py-1 underline-offset-4",
                  id === view
                    ? "font-semibold underline"
                    : "text-link hover:underline",
                )}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      {options ? (
        <form
          key={JSON.stringify([filters, view, day])}
          method="get"
          action={BASE}
          aria-label="Filter the posts"
          className="flex flex-wrap items-end gap-3"
        >
          <input type="hidden" name="view" value={view} />
          {isDay(day) ? <input type="hidden" name="day" value={day} /> : null}
          <Filter
            name="brand"
            label="Brand"
            all="All brands"
            options={options.brands}
            value={filters.brand}
          />
          <Filter
            name="platform"
            label="Platform"
            all="All platforms"
            options={ENUM_VALUES.social_platform.map((p) => ({
              id: p,
              label: enumLabel("social_platform", p),
            }))}
            value={filters.platform}
          />
          <Filter
            name="owner"
            label="Owner"
            all="Everyone"
            options={options.owners}
            value={filters.owner}
          />
          <Filter
            name="status"
            label="Status"
            all="All but cancelled"
            options={STATUSES.map((s) => ({
              id: s,
              label: enumLabel("content_status", s),
            }))}
            value={filters.status}
          />
          <Button type="submit" variant="outline">
            Apply filters
          </Button>
          {filtered ? (
            <Link
              href={url({
                brand: null,
                platform: null,
                account: null,
                owner: null,
                status: null,
              })}
              className="text-link text-sm leading-9 underline-offset-4 hover:underline"
            >
              Clear filters
            </Link>
          ) : null}
        </form>
      ) : (
        <p role="alert" className="text-muted-foreground text-sm">
          The filters could not be loaded. Reload the page to try again.
        </p>
      )}
      {filters.account ? (
        <p className="text-muted-foreground text-sm">
          Only the posts of one social account are shown.
        </p>
      ) : null}

      {posts === null ? (
        <ErrorState description="The posts could not be loaded. Nothing that was saved is lost. Try again in a moment." />
      ) : posts.length === 0 ? (
        <EmptyState
          title={
            filtered
              ? `No posts match these filters ${when}`
              : `No posts planned ${when}`
          }
          icon={Images}
        >
          {filtered
            ? "Clear a filter, or look at other days."
            : writes
              ? "Use New post to add the first one. It starts as an idea."
              : "Posts show here once the Social team plans them."}
        </EmptyState>
      ) : (
        <>
          {view === "list" ? null : (
            <CalendarGrid
              posts={posts}
              alerts={alerts}
              range={range}
              today={today}
              now={now}
            />
          )}
          <DayList
            posts={posts}
            alerts={alerts}
            now={now}
            className={view === "list" ? undefined : "md:hidden"}
          />
          {posts.length >= POST_LIMIT ? (
            <p className="text-muted-foreground text-xs" role="status">
              Showing the first {POST_LIMIT} posts. Use the filters or the week
              to see the rest.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
