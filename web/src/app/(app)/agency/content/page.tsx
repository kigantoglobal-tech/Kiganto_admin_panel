import { Images, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { Cols } from "@/components/data/Cols";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterBar } from "@/components/data/FilterBar";
import { Page, PageHead } from "@/components/data/Page";
import { pillClass } from "@/components/data/pill";
import { Section } from "@/components/data/Section";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
import { SavedViews } from "@/components/views/SavedViews";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, ENUM_VALUES, isEnumValue } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { isTop } from "@/lib/top";
import { ShortPostForm } from "./_components/forms";
import {
  CalendarGrid,
  ContentNav,
  ContentNoAccess,
  DayCards,
  DayList,
  LEDE,
  MonthPlans,
} from "./_components/parts";
import {
  type ContentFilters,
  LATE_LIMIT,
  loadAccountChoices,
  loadLatePosts,
  loadMonthPlans,
  loadOptions,
  loadPosts,
  loadWritable,
  POST_LIMIT,
} from "./_lib/data";
import {
  addDays,
  calendarRange,
  type CalendarRange,
  type CalendarView,
  contentAccess,
  DAYS_AHEAD,
  isDay,
  isTeamLead,
  nextDays,
  nextStep,
  STATUSES,
  writesContent,
} from "./_lib/model";

export const metadata: Metadata = { title: "Social media · Kiganto OS" };

const BASE = "/agency/content";
type View = "days" | CalendarView;
const VIEWS: readonly [View, string][] = [
  ["days", `Next ${DAYS_AHEAD} days`],
  ["month", "Month"],
  ["week", "Week"],
  ["list", "List"],
];
/** What the short form starts with (prototype P:1373); both can be changed there. */
const SHORT_FORM = { inDays: 2, time: "21:00" };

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
const title = (range: CalendarRange | null) =>
  range === null
    ? `Next ${DAYS_AHEAD} days`
    : range.view === "week"
      ? `${formatDate(midday(range.from))} to ${formatDate(midday(range.to))}`
      : monthName(`${range.month}-01`);

/**
 * /agency/content, "Social media" (docs/02 F11, docs/09 §4, prototype P:1369-1375): each brand's month, a short form,
 * then the posts of the next ten days, or by month, week or as a list. The view, the day and the filters live in the
 * URL, so a view can be shared and an alert can open the account it is about. RLS decides every row.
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
  const day = one(params.day);
  // An address with a day and no view is about that day's month: the alerts link that way.
  const view: View =
    VIEWS.find(([id]) => id === asked)?.[0] ?? (isDay(day) ? "month" : "days");
  const range =
    view === "days" ? null : calendarRange(view, isDay(day) ? day : today);
  const writes = writesContent(me.role);
  const [posts, late, options, plans, accounts] = await Promise.all([
    loadPosts(filters, range ?? nextDays(today)),
    range ? [] : loadLatePosts(filters, today),
    loadOptions(),
    loadMonthPlans(today),
    writes ? loadAccountChoices() : null,
  ]);
  const shown = [...(late ?? []), ...(posts ?? [])];
  const [alerts, writable] = await Promise.all([
    loadAlertBadges(
      "content_item",
      shown.map((post) => post.id),
    ),
    writes && !range
      ? loadWritable(shown.map((post) => post.brand_id))
      : new Set<string>(),
  ]);
  const filtered = Object.values(filters).some(Boolean);

  const url = (change: Record<string, string | null>) => {
    const query = new URLSearchParams();
    const all = { view, day: isDay(day) ? day : null, ...filters, ...change };
    for (const [name, value] of Object.entries(all))
      if (value) query.set(name, value);
    return `${BASE}?${query}`;
  };
  const when =
    range === null
      ? `in the next ${DAYS_AHEAD} days`
      : view === "week"
        ? "this week"
        : `in ${monthName(`${range.month}-01`)}`;

  return (
    <Page>
      <PageHead
        above={<PageBar pageKey="content" />}
        title="Social media"
        lede={LEDE}
        actions={
          writes ? (
            <Link
              href={`${BASE}/new${filters.brand ? `?brand=${filters.brand}` : ""}`}
              className={buttonVariants()}
            >
              <Plus aria-hidden="true" />
              New post
            </Link>
          ) : null
        }
      >
        <ContentNav current="calendar" />
      </PageHead>

      <Cols
        main={
          <Section
            id="month-plan"
            title="This month, planned against published"
          >
            <MonthPlans plans={plans} />
          </Section>
        }
        side={
          writes ? (
            <Section id="add-post" title="Add a post">
              {options ? (
                <ShortPostForm
                  brands={options.brands}
                  accounts={accounts}
                  day={addDays(today, SHORT_FORM.inDays)}
                  time={SHORT_FORM.time}
                />
              ) : (
                <p role="alert" className="text-sm">
                  The form could not be loaded. Reload the page to try again.
                </p>
              )}
            </Section>
          ) : null
        }
      />

      <Section
        id="posts"
        title={title(range)}
        card={false}
        action={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {range ? (
              <nav aria-label="Other days" className="flex flex-wrap gap-1">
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
                    scroll={false}
                    aria-label={
                      to === null
                        ? "Today"
                        : `${label} ${view === "week" ? "week" : "month"}`
                    }
                    className={pillClass()}
                  >
                    {label}
                  </Link>
                ))}
              </nav>
            ) : null}
            <nav aria-label="View" className="flex flex-wrap gap-1">
              {VIEWS.map(([id, label]) => (
                <Link
                  key={id}
                  href={url({
                    view: id,
                    ...(id === "days" ? { day: null } : {}),
                  })}
                  scroll={false}
                  aria-current={id === view ? "page" : undefined}
                  className={pillClass(id === view)}
                >
                  {label}
                </Link>
              ))}
            </nav>
          </div>
        }
      >
        {options ? (
          <FilterBar
            action={BASE}
            label="Filter the posts"
            keep={{
              view,
              day: range && isDay(day) ? day : null,
              account: filters.account,
            }}
            filters={[
              {
                name: "brand",
                label: "Brand",
                all: "All brands",
                options: options.brands,
                value: filters.brand,
              },
              {
                name: "platform",
                label: "Platform",
                all: "All platforms",
                options: ENUM_VALUES.social_platform.map((p) => ({
                  id: p,
                  label: enumLabel("social_platform", p),
                })),
                value: filters.platform,
              },
              {
                name: "owner",
                label: "Owner",
                all: "Everyone",
                options: options.owners,
                value: filters.owner,
              },
              {
                name: "status",
                label: "Status",
                all: "All but cancelled",
                options: STATUSES.map((s) => ({
                  id: s,
                  label: enumLabel("content_status", s),
                })),
                value: filters.status,
              },
            ]}
          >
            <SavedViews page="content" />
          </FilterBar>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-muted-foreground text-sm">
              The filters could not be loaded. Reload the page to try again.
            </p>
            <SavedViews page="content" />
          </div>
        )}
        {filters.account ? (
          <p className="text-muted-foreground text-sm">
            Only the posts of one social account are shown.{" "}
            <Link
              href={url({ account: null })}
              scroll={false}
              className="text-link underline underline-offset-4"
            >
              Show all accounts
            </Link>
          </p>
        ) : null}

        {posts !== null && late === null ? (
          <p role="alert" className="text-sm">
            The posts that were planned earlier and are not out yet could not be
            loaded. Try again in a moment.
          </p>
        ) : null}
        {posts === null ? (
          <ErrorState description="The posts could not be loaded. Nothing that was saved is lost. Try again in a moment." />
        ) : shown.length === 0 ? (
          <EmptyState
            title={
              filtered
                ? `No posts match these filters ${when}`
                : `No posts planned ${when}`
            }
            icon={Images}
            headingLevel={3}
          >
            {filtered
              ? "Clear a filter, or look at other days."
              : writes
                ? "Use Add a post to add the first one. It starts as an idea."
                : "Posts show here once the Social team plans them."}
          </EmptyState>
        ) : range === null ? (
          <DayCards
            late={late ?? []}
            posts={posts}
            alerts={alerts}
            steps={
              new Map(
                shown.map((post) => [
                  post.id,
                  nextStep(post, {
                    write: writable.has(post.brand_id),
                    teamLead: isTeamLead(me.role),
                    answers: isTop(me.role) || me.role === "account_manager",
                    internal: post.brand?.kind === "internal",
                    mine: !isTop(me.role) && post.owner_id === me.person.id,
                  }),
                ]),
              )
            }
            today={today}
            now={now}
            lateLimit={LATE_LIMIT}
          />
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
          </>
        )}
        {posts && posts.length >= POST_LIMIT ? (
          <p className="text-muted-foreground text-xs" role="status">
            Showing the first {POST_LIMIT} posts. Use the filters or the week to
            see the rest.
          </p>
        ) : null}
      </Section>
    </Page>
  );
}
