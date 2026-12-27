import { Megaphone, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { Button, buttonVariants } from "@/components/ui/button";
import { SavedViews } from "@/components/views/SavedViews";
import { requireMe } from "@/lib/auth/require-me";
import { formatDateTime } from "@/lib/format";
import { AccountsTable, GroupTable, TEXT_LINK } from "./_components/tables";
import { loadAccounts } from "./_lib/data";
import {
  adsAccess,
  brandName,
  entersAccounts,
  PERIODS,
  periodOf,
  PLATFORM,
  type Platform,
  type Row,
} from "./_lib/model";

export const metadata: Metadata = { title: "Ads · Kiganto OS" };

const SHOW: readonly Option[] = [
  { id: "alerts", label: "With an open alert" },
  { id: "late", label: "Not up to date" },
  { id: "archived", label: "Archived" },
];

/**
 * /agency/ads (docs/02 F12, docs/09 §4): every ad account this person may
 * read, with today's spend against the cap, the month against the budget and
 * the results of one period. Filters live in the URL. The panel reads the ad
 * platforms and never changes anything there (Q-25).
 */
export default async function AdsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!adsAccess(me.role))
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Ads</h1>
        <NoAccess />
      </div>
    );
  const params = await searchParams;
  const period = periodOf(one(params.period));
  const all = await loadAccounts(period);
  const alerts = await loadAlertBadges(
    "ad_account",
    (all ?? []).map((row) => row.account.id),
  );

  const platform = (["meta", "google"] as const).find(
    (p) => p === one(params.platform),
  );
  const wanted = one(params.brand) ?? "";
  const brand = UUID.test(wanted) ? wanted : "";
  const show = SHOW.find((s) => s.id === one(params.show))?.id ?? "";
  const filtered = Boolean(platform || brand || show);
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

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Ads</h1>
        <div className="flex flex-wrap items-center gap-2">
          <PageRemarksBar pageKey="ads" />
          <SavedViews page="ads" />
          {entersAccounts(me.role) ? (
            <Link href="/agency/ads/new" className={buttonVariants()}>
              <Plus aria-hidden="true" />
              Add an ad account
            </Link>
          ) : null}
        </div>
      </div>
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
          <LastSync rows={all} />
          <form
            key={JSON.stringify([period, platform, brand, show])}
            method="get"
            action="/agency/ads"
            aria-label="Filter ad accounts"
            className="flex flex-wrap items-end gap-3"
          >
            <Filter
              name="period"
              label="Results of"
              options={PERIODS}
              value={period}
            />
            <Filter
              name="platform"
              label="Platform"
              all="Both platforms"
              options={(["meta", "google"] as const).map((p) => ({
                id: p,
                label: PLATFORM[p],
              }))}
              value={platform ?? ""}
            />
            <Filter
              name="brand"
              label="Brand"
              all="All brands"
              options={brands}
              value={brand}
            />
            <Filter
              name="show"
              label="Show"
              all="All in use"
              options={SHOW}
              value={show}
            />
            <Button type="submit" variant="outline">
              Apply filters
            </Button>
            {filtered ? (
              <Link
                href={`/agency/ads?period=${period}`}
                className={`text-sm leading-9 ${TEXT_LINK}`}
              >
                Clear filters
              </Link>
            ) : null}
          </form>
          {rows.length === 0 ? (
            <EmptyState
              title="No ad accounts match these filters"
              icon={Megaphone}
            >
              Clear a filter to see more.
            </EmptyState>
          ) : (
            <>
              <section
                aria-labelledby="ads-totals"
                className="flex flex-col gap-3"
              >
                <h2 id="ads-totals" className="text-lg font-semibold">
                  Totals
                </h2>
                <GroupTable rows={rows} period={period} />
              </section>
              <section
                aria-labelledby="ads-accounts"
                className="flex flex-col gap-3"
              >
                <h2 id="ads-accounts" className="text-lg font-semibold">
                  Accounts
                </h2>
                <AccountsTable rows={rows} period={period} alerts={alerts} />
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** When each platform was read last, and how many of its accounts are behind. */
function LastSync({ rows }: { rows: Row[] }) {
  const lines = (["meta", "google"] as Platform[]).flatMap((platform) => {
    const mine = rows.filter(
      ({ account: a }) => a.platform === platform && !a.archived_at,
    );
    if (mine.length === 0) return [];
    const read = mine.flatMap(({ account: a }) => a.last_synced_at ?? []);
    const waiting = mine.length - read.length;
    const old = mine.filter(
      ({ account: a, state }) => a.last_synced_at && !state?.fresh,
    ).length;
    const accounts = (n: number) => (n === 1 ? "1 account" : `${n} accounts`);
    return [
      {
        platform,
        text: [
          read.length > 0
            ? `last read ${formatDateTime(read.sort().at(-1))}`
            : "nothing read yet",
          old > 0 ? `${accounts(old)} not up to date` : null,
          waiting > 0 ? `${accounts(waiting)} not read yet` : null,
        ]
          .filter(Boolean)
          .join(", "),
      },
    ];
  });
  return (
    <ul className="text-muted-foreground text-sm" aria-label="Last sync">
      {lines.map(({ platform, text }) => (
        <li key={platform} data-last-sync={platform}>
          {PLATFORM[platform]}: {text}.
        </li>
      ))}
    </ul>
  );
}

function Filter({
  name,
  label,
  all,
  options,
  value,
}: {
  name: string;
  label: string;
  /** The choice that filters nothing; none for the period. */
  all?: string;
  options: readonly Option[];
  value: string;
}) {
  return (
    <div className="flex max-w-full flex-col gap-1">
      <label htmlFor={`filter-${name}`} className="text-xs font-medium">
        {label}
      </label>
      <select
        id={`filter-${name}`}
        name={name}
        defaultValue={value}
        className={`${INPUT} max-w-56`}
      >
        {all ? <option value="">{all}</option> : null}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
