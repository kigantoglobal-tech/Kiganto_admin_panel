import { BackLink } from "@/components/layout/BackLink";
import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Disclosure } from "@/app/(app)/brands/_components/BrandForms";
import { Facts, Panel } from "@/app/(app)/brands/_components/BrandParts";
import { AnnounceArea } from "@/app/(app)/brands/_components/Filled";
import { type DailySetup, loadDailySetup } from "@/app/(app)/reports/_lib/data";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { LinkChips } from "@/components/data/LinkChips";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card, Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { AlertStrip } from "@/components/alerts/AlertStrip";
import { alertHref } from "@/components/home/model";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatDateTime, formatRupees } from "@/lib/format";
import { isTop } from "@/lib/top";
import { Pair } from "../_components/board";
import {
  ArchiveForm,
  AskStudioForm,
  CampaignForm,
  ChangeForm,
  DetailsForm,
  LimitsForm,
  NewChangeForm,
  NewCheckForm,
  StudioLinkForm,
} from "../_components/forms";
import { NotByHour } from "../_components/not-by-hour";
import { chartFrom, SpendChart } from "../_components/spend-chart";
import {
  AccountBadge,
  AdsTable,
  CampaignsTable,
  CapCell,
  daysFrom,
  DaysTable,
  lastRead,
  LateNote,
  PaceCell,
  PeriodTable,
  TEXT_LINK,
} from "../_components/tables";
import {
  AD_LIMIT,
  CAMPAIGN_LIMIT,
  type Change,
  type Check,
  CHECK_LIMIT,
  loadAccount,
  loadAds,
  loadAsked,
  loadReplacementDue,
  loadBrands,
  loadCampaigns,
  loadChanges,
  loadChecks,
  loadDays,
  loadLinks,
  loadOwners,
  loadStudioItems,
  LOG_LIMIT,
  type OneAccount,
} from "../_lib/data";
import {
  type Account,
  accountLabel,
  accountNumber,
  type AccountState,
  adsAccess,
  asksStudio,
  brandName,
  DETAILS,
  LIMITS,
  PERIODS,
  periodOf,
  PLAN,
  PLATFORM,
  platformLink,
  STUDIO_LINK,
  versionOf,
  whatToDo,
  whyNoTotal,
} from "../_lib/model";

import { nowOf } from "../_lib/today";

export const metadata: Metadata = { title: "Ad account · Kiganto OS" };

function BackToAds() {
  return (
    <BackLink href="/agency/ads" className={`w-fit text-sm ${TEXT_LINK}`}>
      Back to Performance ads
    </BackLink>
  );
}

/** The same words whether the account is missing or not shared, so nothing is told about it. */
function NotAvailable() {
  return (
    <Page>
      <PageHead
        above={<BackToAds />}
        title="Ad account"
        lede="One ad account: its limits, its spend and its ads."
      />
      <NoAccess
        title="This ad account is not available"
        actions={
          <BackLink
            href="/agency/ads"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to Performance ads
          </BackLink>
        }
      >
        It does not exist, or it is on a brand that is not shared with you. Ask
        your team lead if you need it.
      </NoAccess>
    </Page>
  );
}

const failed = (what: string) => (
  <ErrorState
    description={`The ${what} could not be loaded. Try again in a moment.`}
  />
);
const cutNote = (limit: number, what: string) => (
  <p className="text-muted-foreground text-sm">
    Only the first {limit} {what} are shown.
  </p>
);

/**
 * /agency/ads/[id]: one ad account (docs/02 F12; P:1334-1344): its limits and
 * what it spent, when and where it converts, its ads; then its results,
 * campaigns, change log and tracking checks.
 */
export default async function AdAccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const { id } = await params;
  if (!adsAccess(me.role) || !UUID.test(id)) return <NotAvailable />;
  const loaded = await loadAccount(id);
  if (loaded === "error")
    return (
      <ErrorState description="The ad account could not be loaded. Try again in a moment." />
    );
  if (!loaded) return <NotAvailable />;
  const { account: a, state, totals } = loaded;
  const period = periodOf(one((await searchParams).period));
  const lastDay = state?.last_day ?? null;
  const open = a.archived_at === null;
  const writes = loaded.writes && open;
  const limits = loaded.limits && open;
  const today = state?.today ?? istToday();
  const [days, campaigns, ads, changes, checks, brands, owners, links, report] =
    await Promise.all([
      // From the earlier of the two starts: the chart's and the table's.
      lastDay
        ? loadDays(
            [id],
            [daysFrom(lastDay), chartFrom(today)].sort()[0],
            lastDay,
          )
        : [],
      loadCampaigns(id, period),
      loadAds(id),
      loadChanges(id),
      loadChecks(id),
      writes ? loadBrands() : [],
      limits ? loadOwners(a.brand_id) : [],
      loadLinks(a.brand_id),
      loadDailySetup(a.brand_id),
    ]);
  const tired = (ads?.rows ?? []).filter((ad) => ad.fatigued);
  const asks = open && asksStudio(me.role, me.department?.code);
  const [adAlerts, asked, studioItems, due] = await Promise.all([
    loadAlertBadges(
      "ad_creative",
      tired.map((ad) => ad.id),
    ),
    loadAsked((ads?.rows ?? []).map((ad) => ad.id)),
    writes && (ads?.rows ?? []).length > 0 ? loadStudioItems(a.brand_id) : null,
    asks && tired.length > 0 ? loadReplacementDue() : null,
  ]);
  const label = accountLabel(a);
  const why = whyNoTotal(
    a,
    totals.find((t) => t.period === period) ?? null,
    state,
  );
  const link = platformLink(a);
  const campaignOptions = (campaigns?.rows ?? []).map((c) => ({
    id: c.id,
    label: c.name ?? c.external_id,
  }));
  /** The stored owner stays a choice, also when they are not on the brand any more. */
  const ownerOptions =
    a.owner_id && !owners.some((o) => o.id === a.owner_id)
      ? [
          ...owners,
          {
            id: a.owner_id,
            label: `${a.owner ?? "Someone"} (not on the brand)`,
          },
        ]
      : owners;

  // The numbers of today other than the spend are not on this page.
  const now = nowOf({ account: a, state, total: null }, "failed", null);

  return (
    <Page data-ad-account={a.id}>
      <div
        data-remark-anchor={keyId({
          recordType: "ad_account",
          recordId: a.id,
          pageKey: null,
          anchor: null,
        })}
      >
        <PageHead
          above={<BackToAds />}
          title={label}
          lede={
            <>
              {PLATFORM[a.platform]} account {accountNumber(a)} of{" "}
              {a.brand ? (
                <Link
                  href={`/brands/${encodeURIComponent(a.brand.slug)}?tab=ads`}
                  className={TEXT_LINK}
                >
                  {a.brand.name}
                </Link>
              ) : (
                "a brand not shared with you"
              )}
              . The panel only reads. Changes are made at the platform, then
              recorded in the change log.
            </>
          }
          actions={
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: "outline" })}
            >
              {link.label}
              <ExternalLink aria-hidden="true" />{" "}
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          }
        >
          <div className="group/badge flex flex-wrap items-center gap-2">
            {a.connection_status ? (
              <StatusChip
                enumName="connection_status"
                value={a.connection_status}
              />
            ) : null}
            <AccountBadge account={a} />
            <p className="text-muted-foreground text-[13px]" data-last-read="">
              {lastRead(a, state)}.
            </p>
          </div>
          {open && a.connection_status !== "connected" && whatToDo(a) ? (
            <p className="text-sm" data-to-do="">
              {whatToDo(a)}
            </p>
          ) : null}
          {a.platform === "google" ? (
            <p className="text-muted-foreground text-[13px]">
              The button opens the list of accounts, because Google has no link
              to one account. Choose {accountNumber(a)} there.
            </p>
          ) : null}
          <LinkChips
            label={`Links of ${brandName(a)}`}
            links={links}
            className="mt-1"
          />
        </PageHead>
      </div>
      <AccountAlerts id={a.id} alerts={loaded.alerts} />

      <div className="flex min-w-0 flex-col gap-5">
        <Cols
          split="1:1"
          equal
          main={
            <Card>
              <h2 className="text-base font-semibold">Limits</h2>
              <p className="text-muted-foreground -mt-2 text-[13px]">
                Alerts come near the daily cap and at it. The panel never pauses
                a campaign: do that at the platform.
              </p>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <Pair term="Today against the daily cap" data-now="cap">
                  <CapCell account={a} state={state} />
                </Pair>
                <Pair term="This month against the budget" data-now="pace">
                  <PaceCell account={a} state={state} />
                  <PlanNote account={a} state={state} />
                </Pair>
              </dl>
              {limits ? (
                <LimitsForm
                  account={{ ...a, version: versionOf({ ...a }, LIMITS) }}
                  owners={ownerOptions}
                />
              ) : (
                <p className="text-muted-foreground text-[13px]">
                  {open
                    ? "The Performance Ads Team Lead, the Digital Marketing Head and management change the cap, the budget and the targets."
                    : "An archived account keeps its limits as they are."}
                </p>
              )}
              <ReportLine setup={report} slug={a.brand?.slug ?? null} />
            </Card>
          }
          side={
            <Card>
              <h2 className="text-base font-semibold">Spend, last 14 days</h2>
              <SpendChart rows={[now]} days={days} today={today} />
            </Card>
          }
        />
        <NotByHour />
      </div>

      <Section
        id="ad-ads"
        title="Ads and fatigue"
        card={false}
        lede={
          <>
            An ad is fatigued when people saw it more than 3.5 times on average
            in 7 days and its CTR fell by more than 30% in a week. Then it needs
            a replacement from Studio.
            {a.platform === "google"
              ? " Google Ads does not say how often people saw an ad, so it is not known here."
              : ""}
          </>
        }
      >
        <AnnounceArea headingId="ad-ads-heading">
          {ads === null ? (
            failed("ads")
          ) : ads.rows.length === 0 ? (
            <p className="text-sm">
              {a.last_synced_at
                ? "This account has no ads that we know of."
                : "Ads show here once the account was read."}
            </p>
          ) : (
            <>
              {ads.cut ? cutNote(AD_LIMIT, "ads") : null}
              <AdsTable
                account={a}
                rows={ads.rows}
                alerts={adAlerts}
                asked={asked}
                ask={
                  asks
                    ? (ad) => (
                        <AskStudioForm
                          ad={{
                            id: ad.id,
                            brand_id: a.brand_id,
                            label: ad.name ?? ad.external_ad_id,
                          }}
                          today={istToday()}
                          due={due}
                        />
                      )
                    : null
                }
                link={
                  studioItems
                    ? (ad) => {
                        const name = ad.name ?? ad.external_ad_id;
                        return (
                          <Disclosure label="Studio item" about={name}>
                            <StudioLinkForm
                              ad={{
                                id: ad.id,
                                label: name,
                                studio_item_id: ad.studio_item_id,
                                version: versionOf({ ...ad }, STUDIO_LINK),
                              }}
                              items={studioItems}
                            />
                          </Disclosure>
                        );
                      }
                    : null
                }
              />
            </>
          )}
        </AnnounceArea>
      </Section>
      <Section id="ad-results" title="Results" card={false}>
        <PeriodTable
          account={a}
          state={state}
          totals={totals}
          periods={PERIODS}
        />
        <LateNote />
        {!lastDay ? null : days === null ? (
          failed("days")
        ) : (
          <Disclosure label="Spend day by day">
            <DaysTable account={a} lastDay={lastDay} days={days} />
          </Disclosure>
        )}
      </Section>

      <Section id="ad-campaigns" title="Campaigns" card={false}>
        <nav aria-label="Results of" className="flex flex-wrap gap-2">
          {PERIODS.map((p) => (
            <FilterLink
              key={p.id}
              href={`/agency/ads/${a.id}?period=${p.id}`}
              active={p.id === period}
            >
              {p.label}
            </FilterLink>
          ))}
        </nav>
        {campaigns === null ? (
          failed("campaigns")
        ) : campaigns.rows.length === 0 ? (
          <p className="text-sm">
            {a.last_synced_at
              ? "This account has no campaigns that we know of."
              : "Campaigns show here once the account was read."}
          </p>
        ) : (
          <>
            {campaigns.cut ? cutNote(CAMPAIGN_LIMIT, "campaigns") : null}
            <CampaignsTable
              account={a}
              rows={campaigns.rows}
              period={period}
              why={why}
              plan={
                writes
                  ? (c) => (
                      <Disclosure
                        label="Launch plan"
                        about={c.name ?? c.external_id}
                      >
                        <CampaignForm
                          campaign={{
                            id: c.id,
                            planned_launch_on: c.planned_launch_on,
                            priority: c.priority,
                            label: c.name ?? c.external_id,
                            version: versionOf({ ...c }, PLAN),
                          }}
                          setsPriority={
                            isTop(me.role) || me.role === "team_lead"
                          }
                        />
                      </Disclosure>
                    )
                  : null
              }
            />
          </>
        )}
      </Section>

      <Section id="ad-log" title="Change log" card={false}>
        {writes ? (
          <Disclosure label="Record a change">
            <NewChangeForm accountId={a.id} campaigns={campaignOptions} />
          </Disclosure>
        ) : null}
        {changes === null ? (
          failed("change log")
        ) : changes.rows.length === 0 ? (
          <p className="text-sm">No changes recorded yet.</p>
        ) : (
          <>
            {changes.cut ? cutNote(LOG_LIMIT, "changes") : null}
            <ul aria-label="Changes" className="flex flex-col gap-3">
              {changes.rows.map((entry) => (
                <Entry
                  key={entry.id}
                  account={a}
                  entry={entry}
                  campaigns={campaignOptions}
                  writes={writes}
                  mine={entry.changed_by === me.person.id}
                />
              ))}
            </ul>
          </>
        )}
      </Section>

      <Section id="ad-tracking" title="Tracking checks" card={false}>
        <p className="text-sm" data-next-check="">
          {nextCheck(state)}
        </p>
        {writes ? (
          <Disclosure label="Record a tracking check">
            <NewCheckForm accountId={a.id} today={istToday()} />
          </Disclosure>
        ) : null}
        {checks === null ? (
          failed("tracking checks")
        ) : checks.length === 0 ? (
          <p className="text-sm">Not checked yet.</p>
        ) : (
          <>
            {checks.length === CHECK_LIMIT
              ? cutNote(CHECK_LIMIT, "checks, newest first,")
              : null}
            <ul aria-label="Tracking checks" className="flex flex-col gap-3">
              {checks.map((check) => (
                <CheckItem key={check.id} check={check} />
              ))}
            </ul>
          </>
        )}
      </Section>

      <Section id="ad-about" title="About this account">
        <Facts
          items={[
            [
              "Currency",
              a.currency === "INR"
                ? "INR"
                : `${a.currency ?? "Not known"}. Money is not converted, so it is not shown`,
            ],
            ["Time zone", (a.time_zone ?? "Not set").replaceAll("_", " ")],
            [
              "Objective",
              a.objective ? enumLabel("ad_objective", a.objective) : "Not set",
            ],
            [
              "Ads owner",
              a.owner ??
                (a.owner_id ? "Hidden from you" : "Nobody: the Team Lead"),
            ],
            ["Results count", attribution(a)],
          ]}
        />
      </Section>

      {loaded.writes ? (
        <Panel id="ad-settings" title="Settings" announces>
          {writes ? (
            brands === null ? (
              failed("brands")
            ) : (
              <Disclosure
                label={
                  a.last_synced_at
                    ? "Change the brand"
                    : "Change the brand, number or time zone"
                }
              >
                <DetailsForm
                  zone={limits}
                  account={{ ...a, version: versionOf({ ...a }, DETAILS) }}
                  brands={
                    brands.some((b) => b.id === a.brand_id)
                      ? brands
                      : [...brands, { id: a.brand_id, label: brandName(a) }]
                  }
                />
              </Disclosure>
            )
          ) : (
            <p className="text-sm">
              This account is archived: it is not read any more and raises no
              alerts.
            </p>
          )}
          {loaded.limits ? (
            <ArchiveForm
              key={a.archived_at ?? "open"}
              id={a.id}
              archived={!open}
            />
          ) : null}
        </Panel>
      ) : null}
    </Page>
  );
}

/** Whose clicks and views count. TODO(Q-26): 7-day click and 1-day view for Meta. */
function attribution(a: Account): string {
  return a.platform === "meta"
    ? "Within 7 days of a click or 1 day of a view"
    : "As the conversion settings in Google Ads say";
}

/** The brand's daily report (docs/02 F14): on when a contact gets it, so there is no switch here. */
function ReportLine({
  setup,
  slug,
}: {
  setup: DailySetup;
  slug: string | null;
}) {
  if (!slug) return null;
  const contacts =
    setup.recipients && new Set(setup.recipients.map((r) => r.contact_id)).size;
  return (
    <p className="border-t pt-3 text-sm" data-daily-report="">
      {contacts === null
        ? "Who gets the daily report could not be loaded."
        : contacts === 0
          ? "Daily report: nobody at the client gets it yet."
          : `Daily report${setup.time ? ` at ${setup.time}` : ""} to ${contacts} ${contacts === 1 ? "contact" : "contacts"}.`}{" "}
      <Link
        href={`/brands/${encodeURIComponent(slug)}?tab=reports`}
        className={TEXT_LINK}
      >
        Reports of the brand
      </Link>
    </p>
  );
}

/** The account's budget beside the brand's approved plan (P3-T10), when both exist. */
function PlanNote({
  account: a,
  state,
}: {
  account: Account;
  state: AccountState | null;
}) {
  if (!state || state.plan_amount === null || state.budget_from === "plan")
    return null;
  const share = formatRupees(state.plan_amount, { paise: "never" });
  return (
    <span className="text-muted-foreground mt-1 block text-xs">
      The brand&apos;s approved budget plan gives {PLATFORM[a.platform]} {share}
      {state.platform_accounts > 1
        ? ` for its ${state.platform_accounts} accounts there. Give each account its own monthly budget.`
        : state.budget !== null && state.budget !== state.plan_amount
          ? ", which is not this account's own budget."
          : "."}
    </span>
  );
}

function AccountAlerts({
  id,
  alerts,
}: {
  id: string;
  alerts: OneAccount["alerts"];
}) {
  if (alerts === null) return failed("alerts on this account");
  return (
    <AlertStrip
      label="Alerts on this account"
      alerts={alerts}
      hrefOf={(alert) => alertHref(`/agency/ads/${id}`, `alert=${alert}`)}
      pageKey="ads"
    />
  );
}

function Entry({
  account: a,
  entry,
  campaigns,
  writes,
  mine,
}: {
  account: Account;
  entry: Change;
  campaigns: { id: string; label: string }[];
  writes: boolean;
  mine: boolean;
}) {
  const day = formatDate(entry.at);
  const anchor = `row:${entry.id}`;
  // The entry's own campaign stays a choice, also when it is not in the list above.
  const choices =
    entry.campaign_id && !campaigns.some((c) => c.id === entry.campaign_id)
      ? [
          ...campaigns,
          { id: entry.campaign_id, label: entry.campaign ?? "This campaign" },
        ]
      : campaigns;
  return (
    <li
      data-change={entry.id}
      data-remark-anchor={keyId({
        recordType: "ad_account",
        recordId: a.id,
        pageKey: null,
        anchor,
      })}
      className="group/badge bg-card flex min-w-0 flex-col gap-3 rounded-xl border p-4 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 flex-1 basis-48 font-medium wrap-anywhere whitespace-pre-line">
          {entry.change}
        </h3>
        <ThreadBadge
          recordType="ad_account"
          recordId={a.id}
          anchor={anchor}
          label={`Change of ${day}`}
          startPageKey="ads"
          goTo={`/agency/ads/${a.id}`}
          place="Ads"
        />
      </div>
      <dl className="flex flex-col gap-2">
        {(
          [
            ["Campaign", entry.campaign ?? "The whole account"],
            ["Why", entry.reason],
            ["Expected effect", entry.expected_effect ?? "Not written"],
            ["Result", entry.result ?? "Not written yet"],
          ] as const
        ).map(([term, words]) => (
          <div key={term}>
            <dt className="text-muted-foreground text-xs">{term}</dt>
            <dd className="wrap-anywhere whitespace-pre-line">{words}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground text-xs">
        Recorded {formatDateTime(entry.at)} by{" "}
        {entry.by ?? "someone not recorded"}
      </p>
      {writes ? (
        <Disclosure
          label={mine ? "Change this entry" : "Write the result"}
          about={`change of ${day}`}
        >
          <ChangeForm entry={entry} campaigns={choices} mine={mine} />
        </Disclosure>
      ) : null}
    </li>
  );
}

function nextCheck(state: AccountState | null): string {
  if (!state) return "When the next check is due could not be loaded.";
  if (!state.needs_check)
    return `No check is due: no priority campaign is running. ${
      state.last_check_on
        ? `The last one was on ${formatDate(state.last_check_on)}.`
        : ""
    }`.trim();
  const due = state.next_check_on ?? "";
  return due <= istToday()
    ? `A check is due since ${formatDate(due)}: a priority campaign is running.`
    : `The next check is due on ${formatDate(due)}: a priority campaign is running.`;
}

function CheckItem({ check }: { check: Check }) {
  const word = (ok: boolean | null) =>
    ok === null ? "Not looked at" : ok ? "Works" : "Does not work";
  return (
    <li
      data-check={check.id}
      className="bg-card flex min-w-0 flex-col gap-2 rounded-xl border p-4 text-sm"
    >
      <h3 className="font-medium">
        {formatDate(check.checked_on)}
        <span className="text-muted-foreground font-normal">
          {" "}
          by {check.by ?? "someone not recorded"}
        </span>
      </h3>
      <dl className="flex flex-wrap gap-x-6 gap-y-1">
        {(
          [
            ["Pixel or tag", check.pixel_ok],
            ["Conversions from the server", check.capi_ok],
            ["Events", check.events_ok],
          ] as const
        ).map(([term, ok]) => (
          <div key={term}>
            <dt className="text-muted-foreground text-xs">{term}</dt>
            <dd
              className={
                ok === false ? "text-status-critical font-medium" : undefined
              }
            >
              {word(ok)}
            </dd>
          </div>
        ))}
      </dl>
      {check.notes ? (
        <p className="wrap-anywhere whitespace-pre-line">{check.notes}</p>
      ) : null}
    </li>
  );
}
