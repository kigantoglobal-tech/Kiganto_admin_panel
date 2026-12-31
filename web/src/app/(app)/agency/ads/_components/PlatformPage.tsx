import { BackLink } from "@/components/layout/BackLink";
import { ExternalLink, Megaphone } from "lucide-react";
import Link from "next/link";
import {
  one,
  person,
  type SearchParams,
} from "@/app/(app)/decisions/_lib/registers";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterBar } from "@/components/data/FilterBar";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { pillClass } from "@/components/data/pill";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { PageBar } from "@/components/layout/PageBar";
import { BEHIND_TEXT } from "@/components/threads/behind-text";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { cn } from "@/lib/utils";
import { loadAccounts, loadToday } from "../_lib/data";
import {
  accountLabel,
  accountNumber,
  adsAccess,
  brandName,
  entersAccounts,
  needsFixing,
  type Platform,
  platformLink,
  whatToDo,
} from "../_lib/model";
import { type Now, ofPlatform, todayOf, verdict } from "../_lib/today";
import {
  costOf,
  gap,
  count,
  platformPage,
  PlatformFigures,
  resultsOf,
  roasOf,
  SpendOfCap,
  VerdictCell,
} from "./board";
import { AccountBadge, TEXT_LINK } from "./tables";

const BASE = "/agency/ads";

/** What is fixed about each platform: its own words and where its own pages are (P:1355). */
const ABOUT: Record<
  Platform,
  { number: string; via: string; hub: readonly [string, string][] }
> = {
  meta: {
    number: "Ad account number",
    via: "partner access in the Business Manager",
    hub: [
      ["Business Manager", "https://business.facebook.com/"],
      ["Ads Manager", "https://adsmanager.facebook.com/"],
    ],
  },
  google: {
    number: "Customer number",
    via: "manager account",
    hub: [
      ["Kiganto's manager account", "https://ads.google.com/"],
      ["Google Analytics", "https://analytics.google.com/"],
    ],
  },
};

const TABS = [
  { id: "all", label: "All" },
  { id: "fix", label: "Needs fixing" },
  { id: "sales", label: "Sales" },
  { id: "leads", label: "Leads" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** The column of the number, and the line under the name that stands for it between a phone and 1400 px. */
const WIDE = "min-[601px]:max-[1399px]:hidden";
const NARROW = "hidden min-[601px]:max-[1399px]:block";

const inTab = ({ account: a }: Now, tab: Tab): boolean =>
  tab === "all" || (tab === "fix" ? needsFixing(a) : a.objective === tab);

/** By brand, account or number; a number also as Google writes it, with dashes. */
function matches({ account: a }: Now, typed: string): boolean {
  const words = typed.trim().toLowerCase();
  const digits = words.replace(/^act_/, "").replace(/[\s-]/g, "");
  return (
    `${brandName(a)} ${accountLabel(a)}`.toLowerCase().includes(words) ||
    (/^\d+$/.test(digits) && a.external_id.includes(digits))
  );
}

/**
 * /agency/ads/meta and /agency/ads/google (P:1355-1366): every account of one
 * platform today, what is wrong with its connection, and the way into the
 * platform itself.
 */
export async function PlatformPage({
  platform,
  searchParams,
}: {
  platform: Platform;
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const name = platformPage(platform);
  const about = ABOUT[platform];
  const lede = `Every brand on ${name}, with a way into its own account. Access runs through Kiganto's ${about.via}, so nobody logs in to each brand.`;
  if (!adsAccess(me.role))
    return (
      <Page>
        <PageHead title={name} lede={lede} />
        <NoAccess />
      </Page>
    );
  const params = await searchParams;
  const tab = TABS.find((t) => t.id === one(params.show))?.id ?? "all";
  const typed = (one(params.q) ?? "").slice(0, 80);
  const all = await loadAccounts("last_7");
  const mine = (all ?? []).filter((row) => row.account.platform === platform);
  const rows = ofPlatform(await loadToday(mine), platform);
  const found = rows.filter((row) => inTab(row, tab) && matches(row, typed));
  const alerts = await loadAlertBadges(
    "ad_account",
    found.map((row) => row.account.id),
  );
  const here = `${BASE}/${platform}`;
  const hrefOf = (id: Tab) => {
    const query = new URLSearchParams({
      ...(id === "all" ? {} : { show: id }),
      ...(typed ? { q: typed } : {}),
    }).toString();
    return query ? `${here}?${query}` : here;
  };

  return (
    <Page>
      <PageHead
        above={
          <>
            <PageBar pageKey="ads" />
            <BackLink href={BASE} className={`w-fit text-sm ${TEXT_LINK}`}>
              Back to Performance ads
            </BackLink>
          </>
        }
        title={name}
        lede={lede}
        actions={about.hub.map(([label, href]) => (
          <a
            key={href}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {label}
            <ExternalLink aria-hidden="true" />{" "}
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ))}
      />
      {all === null ? (
        <ErrorState description="The ad accounts could not be loaded. Try again in a moment." />
      ) : rows.length === 0 ? (
        <EmptyState title={`No accounts on ${name}`} icon={Megaphone}>
          {entersAccounts(me.role)
            ? "Add the first one on Performance ads."
            : "They show here once the Performance Ads team has entered them on your brands."}
        </EmptyState>
      ) : (
        <>
          <PlatformFigures rows={rows} platform={platform} />
          <section
            aria-label={`Accounts on ${name}`}
            className="flex min-w-0 flex-col gap-3.5"
          >
            <nav aria-label="Which accounts" className="flex flex-wrap gap-1">
              {TABS.map((t) => (
                <Link
                  key={t.id}
                  href={hrefOf(t.id)}
                  scroll={false}
                  aria-current={t.id === tab ? "page" : undefined}
                  className={pillClass(t.id === tab, "gap-1.5")}
                >
                  {t.label}{" "}
                  <span className="text-xs tabular-nums">
                    {rows.filter((row) => inTab(row, t.id)).length}
                  </span>
                </Link>
              ))}
            </nav>
            <FilterBar
              action={here}
              label={`Search ${name}`}
              keep={{ show: tab === "all" ? null : tab }}
              search={{
                label: `Search brand or ${about.number.toLowerCase()}`,
                value: typed || null,
              }}
              found={count(found.length, "account")}
            />
            {found.length === 0 ? (
              <EmptyState title="No account matches" icon={Megaphone}>
                {tab === "fix" && !typed
                  ? "Every account is connected."
                  : "Clear the search or choose All to see more."}
              </EmptyState>
            ) : (
              <AccountsToday
                name={name}
                number={about.number}
                rows={found}
                alerts={alerts}
              />
            )}
          </section>
        </>
      )}
    </Page>
  );
}

function AccountsToday({
  name,
  number,
  rows,
  alerts,
}: {
  name: string;
  number: string;
  rows: readonly Now[];
  alerts: ReadonlyMap<string, AlertBadgeCount>;
}) {
  return (
    <Table label={`${name} accounts today`} stack>
      <thead>
        <tr>
          <Th>Brand</Th>
          <Th className={WIDE}>{number}</Th>
          <Th>Connection</Th>
          <Th num>Spend / cap</Th>
          <Th num>Results</Th>
          <Th num>Cost per result</Th>
          <Th num>ROAS</Th>
          <Th>Status</Th>
          <Th>Open</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const a = row.account;
          const today = todayOf([row]);
          const todo = whatToDo(a);
          const manager = person(a.brand?.manager)?.name;
          const link = platformLink(a);
          return (
            <tr key={a.id} data-account-today={a.id} className="group/badge">
              <th scope="row" className="min-w-36 text-left font-normal">
                {a.brand ? (
                  <Link
                    href={`/brands/${encodeURIComponent(a.brand.slug)}?tab=ads`}
                    className="text-link font-medium underline-offset-4 hover:underline"
                  >
                    {a.brand.name}
                  </Link>
                ) : (
                  brandName(a)
                )}{" "}
                <span className={BEHIND_TEXT}>
                  <AccountBadge account={a} follows />
                  <AlertBadge
                    label={accountLabel(a)}
                    count={alerts.get(a.id)}
                  />
                </span>
                <span className="text-muted-foreground block text-xs">
                  {[
                    a.objective
                      ? enumLabel("ad_objective", a.objective)
                      : "No objective set",
                    manager ? `AM ${manager}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className={cn("text-muted-foreground text-xs", NARROW)}>
                  {accountNumber(a)}
                </span>
              </th>
              <Td l={number} className={cn("tabular-nums", WIDE)}>
                {accountNumber(a)}
              </Td>
              <Td l="Connection" className="max-w-72 min-w-32">
                {a.connection_status ? (
                  <StatusChip
                    enumName="connection_status"
                    value={a.connection_status}
                  />
                ) : (
                  "Not known"
                )}
                {todo ? (
                  <span className="text-muted-foreground mt-1 block text-xs">
                    {todo}
                  </span>
                ) : null}
                {a.connection_status === "payment_issue" && a.brand ? (
                  <Link
                    href={`/brands/${encodeURIComponent(a.brand.slug)}#issues`}
                    className={`text-xs ${TEXT_LINK}`}
                  >
                    Raise a client issue{" "}
                    <span className="sr-only">for {a.brand.name}</span>
                  </Link>
                ) : null}
              </Td>
              <Td num l="Spend / cap" className="min-w-32">
                <SpendOfCap rows={[row]} />
              </Td>
              <Td num l="Results">
                {resultsOf(today) ?? gap(today)}
              </Td>
              <Td num l="Cost per result">
                {costOf(today) ?? gap(today)}
              </Td>
              <Td num l="ROAS">
                {roasOf(today) ?? gap(today)}
              </Td>
              <Td l="Status">
                <VerdictCell verdict={verdict([row])} />
              </Td>
              <Td l="Open">
                <span className="flex flex-wrap items-center gap-1.5">
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({ size: "sm" })}
                  >
                    {/* The head of the column says "Open". */}
                    <span className="sr-only">Open</span>{" "}
                    {link.label.replace(/^Open (in )?/, "")}{" "}
                    <span aria-hidden="true">↗</span>
                    <span className="sr-only">
                      {" "}
                      for {accountLabel(a)} (opens in a new tab)
                    </span>
                  </a>
                  <Link
                    href={`${BASE}/${a.id}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                  >
                    Details{" "}
                    <span className="sr-only">of {accountLabel(a)}</span>
                  </Link>
                </span>
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
