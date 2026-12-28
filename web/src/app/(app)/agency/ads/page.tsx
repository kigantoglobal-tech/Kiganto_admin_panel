import { Megaphone, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterBar } from "@/components/data/FilterBar";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
import { SavedViews } from "@/components/views/SavedViews";
import { requireMe } from "@/lib/auth/require-me";
import { formatDateTime } from "@/lib/format";
import {
  BrandPanel,
  BrandsTable,
  count,
  PLATFORMS,
  PlatformTiles,
  TodayFigures,
} from "./_components/board";
import { chartFrom } from "./_components/spend-chart";
import { AccountsTable, GroupTable } from "./_components/tables";
import { loadAccounts, loadDays, loadLinks, loadToday } from "./_lib/data";
import {
  adsAccess,
  brandName,
  entersAccounts,
  PERIODS,
  periodOf,
  PLATFORM,
  type Row,
} from "./_lib/model";
import { brandsNow } from "./_lib/today";

export const metadata: Metadata = { title: "Performance ads · Kiganto OS" };

const TITLE = "Performance ads";
const LEDE =
  "Every brand's Meta and Google Ads accounts in one table, read every hour, so nobody logs in to each account. The panel only reads: changes are made at the platform.";

const SHOW: readonly Option[] = [
  { id: "alerts", label: "With an open alert" },
  { id: "late", label: "Not up to date" },
  { id: "archived", label: "Archived" },
];

/**
 * /agency/ads (docs/02 F12, docs/09 §4; P:1328-1344): today over all brands,
 * the way to each platform, one line a brand with one brand open below, then
 * every account with the results of a period. Everything chosen lives in the
 * URL. The panel reads the ad platforms and never changes anything there
 * (Q-25).
 */
export default async function AdsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!adsAccess(me.role))
    return (
      <Page>
        <PageHead title={TITLE} lede={LEDE} />
        <NoAccess />
      </Page>
    );
  const params = await searchParams;
  const period = periodOf(one(params.period));
  const all = await loadAccounts(period);
  const platform = PLATFORMS.find((p) => p === one(params.platform));
  const id = (name: string) => {
    const value = one(params[name]) ?? "";
    return UUID.test(value) ? value : "";
  };
  const brand = id("brand");
  const show = SHOW.find((s) => s.id === one(params.show))?.id ?? "";

  const [alerts, now] = await Promise.all([
    loadAlertBadges(
      "ad_account",
      (all ?? []).map((row) => row.account.id),
    ),
    loadToday(all ?? []),
  ]);
  const list = brandsNow(now);
  // The brand asked for, else the one the accounts are filtered by, else the first.
  const wanted = id("open") || brand;
  const open = list.find((b) => b.id === wanted) ?? list[0] ?? null;
  const today = istToday();
  const [links, days] = open
    ? await Promise.all([
        loadLinks(open.id),
        loadDays(
          open.rows.map((row) => row.account.id),
          chartFrom(today),
          today,
        ),
      ])
    : [[], []];

  const rows = (all ?? []).filter(
    ({ account: a, state }) =>
      (!platform || a.platform === platform) &&
      (!brand || a.brand_id === brand) &&
      (show === "archived") === (a.archived_at !== null) &&
      (show !== "alerts" || alerts.has(a.id)) &&
      (show !== "late" || !state?.fresh),
  );
  const brands = [
    ...new Map((all ?? []).map(({ account: a }) => [a.brand_id, brandName(a)])),
  ].map(([id, label]) => ({ id, label }));
  const openHref = (brandId: string) => {
    const query = new URLSearchParams({
      ...(period === periodOf(undefined) ? {} : { period }),
      ...(platform ? { platform } : {}),
      ...(brand ? { brand } : {}),
      ...(show ? { show } : {}),
      open: brandId,
    });
    return `/agency/ads?${query.toString()}#ads-brand`;
  };

  return (
    <Page>
      <PageHead
        above={<PageBar pageKey="ads" />}
        title={TITLE}
        lede={LEDE}
        actions={
          entersAccounts(me.role) ? (
            <Link href="/agency/ads/new" className={buttonVariants()}>
              <Plus aria-hidden="true" />
              Add an ad account
            </Link>
          ) : null
        }
      >
        {all && all.length > 0 ? <LastSync rows={all} /> : null}
      </PageHead>
      {all === null ? (
        <ErrorState description="The ad accounts could not be loaded. Try again in a moment." />
      ) : all.length === 0 ? (
        <EmptyState title="No ad accounts" icon={Megaphone}>
          {entersAccounts(me.role)
            ? "Add the first one. It shows figures once the client has shared it with Kiganto and it was read."
            : "They show here once the Performance Ads team has entered them on your brands."}
        </EmptyState>
      ) : (
        <>
          {open ? (
            <>
              <div className="flex flex-col gap-4">
                <TodayFigures rows={now} />
                <PlatformTiles rows={now} />
              </div>
              <Section
                id="ads-today"
                title="All brands, today"
                lede="A brand's name opens it below. Near and over the cap follow the limits of the alerts. Low ROAS means that a sales account is under its floor over the last 7 whole days."
                card={false}
              >
                <BrandsTable brands={list} open={open.id} hrefOf={openHref} />
              </Section>
              <BrandPanel
                brand={open}
                links={links}
                days={days}
                today={today}
                alerts={alerts}
              />
            </>
          ) : null}
          <Section
            id="ads-accounts"
            title="Accounts and results"
            lede="Every account with the results of a period of whole days."
            card={false}
          >
            <FilterBar
              action="/agency/ads"
              label="Filter ad accounts"
              keep={{ open: id("open") || null }}
              filters={[
                {
                  name: "period",
                  label: "Results of",
                  options: PERIODS,
                  value: period,
                  standard: periodOf(undefined),
                },
                {
                  name: "platform",
                  label: "Platform",
                  all: "Both platforms",
                  options: PLATFORMS.map((p) => ({
                    id: p,
                    label: PLATFORM[p],
                  })),
                  value: platform ?? null,
                },
                {
                  name: "brand",
                  label: "Brand",
                  all: "All brands",
                  options: brands,
                  value: brand || null,
                },
                {
                  name: "show",
                  label: "Show",
                  all: "All in use",
                  options: SHOW,
                  value: show || null,
                },
              ]}
              found={count(rows.length, "account")}
            >
              <SavedViews page="ads" />
            </FilterBar>
            {rows.length === 0 ? (
              <EmptyState
                title="No ad accounts match these filters"
                headingLevel={3}
                icon={Megaphone}
              >
                Clear a filter to see more.
              </EmptyState>
            ) : (
              <>
                <h3 className="text-base font-semibold">Totals</h3>
                <GroupTable rows={rows} period={period} />
                <h3 className="mt-3 text-base font-semibold">Accounts</h3>
                <AccountsTable rows={rows} period={period} alerts={alerts} />
              </>
            )}
          </Section>
        </>
      )}
    </Page>
  );
}

/** When each platform was read last, and how many of its accounts are behind. */
function LastSync({ rows }: { rows: Row[] }) {
  const lines = PLATFORMS.flatMap((platform) => {
    const mine = rows.filter(
      ({ account: a }) => a.platform === platform && !a.archived_at,
    );
    if (mine.length === 0) return [];
    const read = mine.flatMap(({ account: a }) => a.last_synced_at ?? []);
    const waiting = mine.length - read.length;
    const old = mine.filter(
      ({ account: a, state }) => a.last_synced_at && !state?.fresh,
    ).length;
    return [
      {
        platform,
        text: [
          read.length > 0
            ? `last read ${formatDateTime(read.sort().at(-1))}`
            : "nothing read yet",
          old > 0 ? `${count(old, "account")} not up to date` : null,
          waiting > 0 ? `${count(waiting, "account")} not read yet` : null,
        ]
          .filter(Boolean)
          .join(", "),
      },
    ];
  });
  return (
    <ul className="text-muted-foreground text-[13px]" aria-label="Last sync">
      {lines.map(({ platform, text }) => (
        <li key={platform} data-last-sync={platform}>
          {PLATFORM[platform]}: {text}.
        </li>
      ))}
    </ul>
  );
}
