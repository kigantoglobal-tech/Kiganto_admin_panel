import Link from "next/link";
import type { ReactNode } from "react";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { addDays } from "@/app/(app)/updates/_lib/dates";
import { Bar } from "@/components/data/Bar";
import { isEnded } from "@/app/(app)/tasks/_lib/handoff";
import { Chip } from "@/components/data/Chip";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatDateTime, formatRupees } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Ad, Asked, Day } from "../_lib/data";
import {
  type Account,
  type AccountState,
  accountLabel,
  accountNumber,
  awaited,
  brandName,
  costPer,
  costText,
  countText,
  ctr,
  fatigueText,
  floorOf,
  type Group,
  groups,
  inRupees,
  measures,
  moneyText,
  pctText,
  type Period,
  periodLabel,
  PLATFORM,
  platformLink,
  roas,
  roasText,
  type Row,
  type Sums,
  statusWords,
  type Total,
  whyNoTotal,
} from "../_lib/model";

const BASE = "/agency/ads";
export const TD = "px-3 py-2 text-left align-top";
export const NUM = `${TD} text-right tabular-nums whitespace-nowrap`;
/** A platform's name can be one very long word. */
export const NAME = "min-w-44 max-w-72 wrap-anywhere whitespace-normal";
const NOTE = "text-muted-foreground block text-xs font-normal";
/** A link inside or above text is always underlined, not by colour alone. */
export const TEXT_LINK = "text-link underline underline-offset-4";

/** A table that scrolls in its own frame, so the page is never wider than a phone. */
export function Frame({
  label,
  heads,
  stack = false,
  children,
}: {
  label: string;
  heads: readonly [string, "text" | "number"][];
  /** On a phone each row is a block (Table.tsx); every cell then has its data-l. */
  stack?: boolean;
  children: ReactNode;
}) {
  return (
    <ScrollRegion label={label} className="bg-card rounded-xl border">
      <table className="w-full text-sm" data-stack={stack ? "" : undefined}>
        <caption className="sr-only">{label}</caption>
        <thead className="text-muted-foreground text-xs">
          <tr className="border-b">
            {heads.map(([head, kind]) => (
              <th
                key={head}
                scope="col"
                className={cn(
                  TD,
                  "font-medium whitespace-nowrap",
                  kind === "number" && "text-right",
                )}
              >
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">{children}</tbody>
      </table>
    </ScrollRegion>
  );
}

// ------------------------------------------------------------------ an account now

/** Whether what is shown can be trusted, and up to when (docs/08 rule 5). */
export function lastRead(a: Account, state: AccountState | null): string {
  if (a.archived_at) return `Archived ${formatDate(a.archived_at)}`;
  if (awaited(a)) return "Waiting for access. Nothing read yet";
  if (!a.last_synced_at) return "Never read";
  const at = formatDateTime(a.last_synced_at);
  return state?.fresh ? `Read ${at}` : `Last read ${at}. Figures may be old`;
}

/** Today's spend against the daily cap. */
export function CapCell({
  account: a,
  state,
}: {
  account: Account;
  state: AccountState | null;
}) {
  if (!inRupees(a) && !awaited(a)) return <>{moneyText(a, null)}</>;
  if (!state) return <>Could not be loaded</>;
  if (state.spend_today === null)
    return (
      <>
        {a.last_synced_at ? "Not read yet today" : "Nothing read yet"}
        {a.daily_cap === null ? null : (
          <span className={NOTE}>Cap {formatRupees(a.daily_cap)}</span>
        )}
      </>
    );
  const spent = formatRupees(state.spend_today, { paise: "never" });
  const old = state.fresh ? null : (
    <span className={NOTE}>At {formatDateTime(state.spend_at)}</span>
  );
  if (a.daily_cap === null || state.cap_pct === null)
    return (
      <>
        {spent}
        <span className={NOTE}>No cap set</span>
        {old}
      </>
    );
  const pct = Math.floor(state.cap_pct);
  return (
    <span data-cap={pct}>
      {spent} of {formatRupees(a.daily_cap)}
      <Bar
        percent={pct}
        tone={
          state.cap_state === "over"
            ? "critical"
            : state.cap_state
              ? "attention"
              : "accent"
        }
        className="mt-1"
      />
      <span className={NOTE}>
        {pct}% of the cap
        {state.cap_state === "over"
          ? ": reached"
          : state.cap_state
            ? ": near the cap"
            : ""}
      </span>
      {old}
    </span>
  );
}

/** The month so far against the same part of the budget. */
export function PaceCell({
  account: a,
  state,
}: {
  account: Account;
  state: AccountState | null;
}) {
  if (!inRupees(a) && !awaited(a)) return <>{moneyText(a, null)}</>;
  if (!state) return <>Could not be loaded</>;
  const budget =
    state.budget === null
      ? "No monthly budget set"
      : `${formatRupees(state.budget, { paise: "never" })}${
          state.budget_from === "plan" ? " from the budget plan" : ""
        }`;
  if (state.month_spend === null)
    return (
      <>
        {!a.last_synced_at
          ? "Nothing read yet"
          : !a.history_read_at
            ? "The first 35 days are still being read"
            : state.pace_days === null
              ? "No whole day of the month yet"
              : "Data incomplete"}
        <span className={NOTE}>{budget}</span>
      </>
    );
  const spent = formatRupees(state.month_spend, { paise: "never" });
  if (state.pace_pct === null || state.budget === null)
    return (
      <>
        {spent}
        <span className={NOTE}>{budget}</span>
      </>
    );
  const pct = Math.floor(state.pace_pct);
  return (
    <span data-pace={pct}>
      {spent} of {budget}
      <Bar
        percent={(state.month_spend / state.budget) * 100}
        tone={state.pace_state ? "attention" : "accent"}
        className="mt-1"
      />
      <span className={NOTE}>
        {pct}% of its pace to {formatDate(state.last_day)}
        {state.pace_state ? `: too ${state.pace_state}` : ""}
      </span>
    </span>
  );
}

// ------------------------------------------------------------------ sums

/** One ratio, and its limit when it is on the wrong side of it. */
function Against({
  children,
  limit,
  missed,
}: {
  children: string;
  limit?: string;
  missed: boolean;
}) {
  return (
    <>
      <span className={missed ? "text-status-critical font-medium" : undefined}>
        {children}
      </span>
      {limit ? (
        <span className={cn(NOTE, "whitespace-normal")}>{limit}</span>
      ) : null}
    </>
  );
}

const SUM_HEADS: readonly [string, "number"][] = [
  ["Spend", "number"],
  ["ROAS", "number"],
  ["Cost per purchase", "number"],
  ["Cost per lead", "number"],
  ["CTR", "number"],
  ["Cost per click", "number"],
];

/** The six figures of one account or campaign over a period. Sum over sum, always (G-11). */
function SumCells({
  sums,
  account: a,
  why,
  best,
}: {
  sums: Sums | null;
  account: Account;
  /** The best ROAS in the table, in hundredths: then each one has a bar against it. */
  best?: number;
  /** Why there are none. */
  why: string | null;
}) {
  if (!sums || why)
    return (
      <>
        <td data-l="Spend" className={cn(NUM, "min-w-36 whitespace-normal")}>
          {why}
        </td>
        {SUM_HEADS.slice(1).map(([head]) => (
          <td key={head} data-l={head} className={NUM}>
            —
          </td>
        ))}
      </>
    );
  const shows = measures(a.objective);
  const ratio = shows.sales ? roas(sums) : null;
  const floor = floorOf(a);
  const purchase = shows.sales ? costPer(sums.spend, sums.purchases) : null;
  const lead = shows.leads ? costPer(sums.spend, sums.leads) : null;
  const target = (paise: number | null, value: number | null) =>
    paise === null || value === null
      ? { missed: false }
      : {
          limit: `${value > paise ? "over the target of" : "target"} ${formatRupees(paise)}`,
          missed: value > paise,
        };
  return (
    <>
      <td
        data-l="Spend"
        className={cn(NUM, sums.spend === null && "min-w-36 whitespace-normal")}
      >
        {moneyText(a, sums.spend)}
      </td>
      <td data-l="ROAS" className={NUM}>
        <Against
          limit={
            a.objective === "sales" && ratio !== null
              ? `${ratio < floor ? "under the floor of" : "floor"} ${roasText(floor)}`
              : undefined
          }
          missed={a.objective === "sales" && ratio !== null && ratio < floor}
        >
          {roasText(ratio)}
        </Against>
        {best && ratio !== null ? (
          <Bar
            percent={(ratio / best) * 100}
            tone={
              a.objective === "sales" && ratio < floor ? "critical" : "accent"
            }
            className="mt-1"
          />
        ) : null}
      </td>
      <td data-l="Cost per purchase" className={NUM}>
        <Against {...target(a.cpa_target, purchase)}>
          {costText(purchase)}
        </Against>
      </td>
      <td data-l="Cost per lead" className={NUM}>
        <Against {...target(a.cpl_target, lead)}>{costText(lead)}</Against>
      </td>
      <td data-l="CTR" className={NUM}>
        {pctText(ctr(sums))}
      </td>
      <td data-l="Cost per click" className={NUM}>
        {costText(costPer(sums.spend, sums.clicks))}
      </td>
    </>
  );
}

/** The newest days are never final, so nobody cuts a good campaign too early. */
export function LateNote() {
  return (
    <p className="text-muted-foreground text-xs" data-late-note="">
      Conversions are still added to the last days: up to 7 days later at Meta,
      30 days or more at Google Ads. Until then ROAS looks lower, and costs per
      purchase and lead higher, than they will be.
    </p>
  );
}

/** Totals, one line for each platform and currency; nothing is added across them. */
export function GroupTable({ rows, period }: { rows: Row[]; period: Period }) {
  const all = groups(rows);
  if (all.length === 0) return null;
  const share = (g: Group, of: number) =>
    of === 0 ? "none" : of === g.counted ? "all" : `${of} of ${g.counted}`;
  return (
    <div className="flex flex-col gap-2">
      <Frame
        label={`Totals, ${periodLabel(period).toLowerCase()}`}
        stack
        heads={[
          ["Platform", "text"],
          ["Accounts counted", "text"],
          ...SUM_HEADS,
        ]}
      >
        {all.map((g) => {
          const money = (paise: number | null) =>
            paise === null && g.currency !== "INR"
              ? `Not shown, in ${g.currency}`
              : formatRupees(paise, { paise: "never" });
          return (
            <tr
              key={`${g.platform}${g.currency}`}
              data-group={`${g.platform}:${g.currency}`}
            >
              <th scope="row" className={cn(TD, "font-medium")}>
                {PLATFORM[g.platform]}
                <span className={NOTE}>{g.currency}</span>
              </th>
              <td data-l="Accounts counted" className={TD}>
                {g.counted} of {g.accounts}
                {g.counted < g.accounts ? (
                  <span className={NOTE}>
                    {g.accounts - g.counted} without complete data
                  </span>
                ) : null}
              </td>
              <td data-l="Spend" className={NUM}>
                {g.counted ? money(g.all.spend) : "—"}
              </td>
              <td data-l="ROAS" className={NUM}>
                {roasText(roas(g.sales))}
                <span className={NOTE}>
                  Sales accounts: {share(g, g.salesAccounts)}
                </span>
              </td>
              <td data-l="Cost per purchase" className={NUM}>
                {costText(costPer(g.sales.spend, g.sales.purchases))}
                <span className={NOTE}>
                  Sales accounts: {share(g, g.salesAccounts)}
                </span>
              </td>
              <td data-l="Cost per lead" className={NUM}>
                {costText(costPer(g.leads.spend, g.leads.leads))}
                <span className={NOTE}>
                  Lead accounts: {share(g, g.leadsAccounts)}
                </span>
              </td>
              <td data-l="CTR" className={NUM}>
                {pctText(ctr(g.all))}
              </td>
              <td data-l="Cost per click" className={NUM}>
                {costText(costPer(g.all.spend, g.all.clicks))}
              </td>
            </tr>
          );
        })}
      </Frame>
      <p className="text-muted-foreground text-xs">
        Meta and Google Ads count conversions differently, so they are not added
        together. Accounts in different currencies are not either. Every ratio
        is the total divided by the total, never an average of averages.
      </p>
      <LateNote />
    </div>
  );
}

export function AccountsTable({
  rows,
  period,
  alerts,
  showBrand = true,
}: {
  rows: Row[];
  period: Period;
  alerts: ReadonlyMap<string, AlertBadgeCount>;
  showBrand?: boolean;
}) {
  return (
    <Frame
      label="Ad accounts"
      stack
      heads={[
        ["Account", "text"],
        ["Today against the cap", "text"],
        ["This month against the budget", "text"],
        ...SUM_HEADS.map(
          ([head, kind]) =>
            [
              head === "Spend"
                ? `Spend, ${periodLabel(period).toLowerCase()}`
                : head,
              kind,
            ] as [string, "number"],
        ),
      ]}
    >
      {rows.map(({ account: a, state, total }) => (
        <tr
          key={a.id}
          data-ad-account={a.id}
          data-remark-anchor={keyId({
            recordType: "ad_account",
            recordId: a.id,
            pageKey: null,
            anchor: null,
          })}
          className="group/badge"
        >
          <th scope="row" className={cn(TD, NAME, "font-normal")}>
            <Link
              href={`${BASE}/${a.id}`}
              className={cn(TEXT_LINK, "font-medium")}
            >
              {accountLabel(a)}
            </Link>
            <span className={NOTE}>
              {[
                showBrand ? brandName(a) : null,
                PLATFORM[a.platform],
                accountNumber(a),
                a.owner ? `Owner ${a.owner}` : "No owner",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-2">
              {a.connection_status ? (
                <StatusChip
                  enumName="connection_status"
                  value={a.connection_status}
                />
              ) : null}
              <AlertBadge label={accountLabel(a)} count={alerts.get(a.id)} />
              <AccountBadge account={a} follows />
            </span>
            <span className={cn(NOTE, "mt-1")} data-last-read="">
              {lastRead(a, state)}
            </span>
          </th>
          <td data-l="Today against the cap" className={cn(TD, "min-w-36")}>
            <CapCell account={a} state={state} />
          </td>
          <td
            data-l="This month against the budget"
            className={cn(TD, "min-w-42")}
          >
            <PaceCell account={a} state={state} />
          </td>
          <SumCells
            sums={total}
            account={a}
            why={whyNoTotal(a, total, state)}
          />
        </tr>
      ))}
    </Frame>
  );
}

export function AccountBadge({
  account: a,
  follows,
}: {
  account: Account;
  follows?: boolean;
}) {
  return (
    <ThreadBadge
      recordType="ad_account"
      recordId={a.id}
      label={accountLabel(a)}
      startPageKey="ads"
      goTo={`${BASE}/${a.id}`}
      place="Performance ads"
      follows={follows}
    />
  );
}

/** One account over the four periods. */
export function PeriodTable({
  account,
  state,
  totals,
  periods,
}: {
  account: Account;
  state: AccountState | null;
  totals: Total[];
  periods: readonly { id: Period; label: string }[];
}) {
  return (
    <Frame
      label="Results by period"
      stack
      heads={[["Period", "text"], ...SUM_HEADS]}
    >
      {periods.map(({ id, label }) => {
        const total = totals.find((t) => t.period === id) ?? null;
        return (
          <tr key={id} data-period={id}>
            <th scope="row" className={cn(TD, "font-medium whitespace-nowrap")}>
              {label}
              {total && total.first_day <= total.last_day ? (
                <span className={NOTE}>
                  {total.first_day === total.last_day
                    ? formatDate(total.last_day)
                    : `${formatDate(total.first_day)} to ${formatDate(total.last_day)}`}
                </span>
              ) : null}
            </th>
            <SumCells
              sums={total}
              account={account}
              why={whyNoTotal(account, total, state)}
            />
          </tr>
        );
      })}
    </Frame>
  );
}

// ------------------------------------------------------------------ day by day

const DAYS = 30;

/** Spend of each of the last 30 whole days that were read: a bar with its number beside it. */
export function DaysTable({
  account: a,
  lastDay,
  days,
}: {
  account: Account;
  lastDay: string;
  days: Day[];
}) {
  const spent = new Map(days.map((d) => [d.date, d.spend]));
  const most = Math.max(1, ...days.map((d) => d.spend ?? 0));
  return (
    <Frame
      label={`Spend by day, ${DAYS} days to ${formatDate(lastDay)}`}
      heads={[
        ["Day", "text"],
        ["Share of the highest day", "text"],
        ["Spend", "number"],
      ]}
    >
      {Array.from({ length: DAYS }, (_, i) => addDays(lastDay, -i)).map(
        (day) => {
          const spend = spent.get(day);
          return (
            <tr key={day}>
              <th
                scope="row"
                className="px-3 py-1 text-left font-normal whitespace-nowrap"
              >
                {formatDate(day)}
              </th>
              <td className="w-full px-3 py-1">
                {spend ? <Bar percent={(spend / most) * 100} /> : null}
              </td>
              <td className="px-3 py-1 text-right whitespace-nowrap tabular-nums">
                {spend === undefined
                  ? a.history_read_at
                    ? "Did not run"
                    : "Not read"
                  : moneyText(a, spend)}
              </td>
            </tr>
          );
        },
      )}
    </Frame>
  );
}

export const daysFrom = (lastDay: string): string => addDays(lastDay, 1 - DAYS);

// ------------------------------------------------------------------ campaigns and ads

export interface CampaignRow {
  id: string;
  external_id: string;
  name: string | null;
  status: string | null;
  planned_launch_on: string | null;
  launched_on: string | null;
  priority: boolean | null;
  sums: Sums | null;
}

export function CampaignsTable({
  account: a,
  rows,
  period,
  why,
  plan,
}: {
  account: Account;
  rows: CampaignRow[];
  period: Period;
  /** Why the account has no sums for the period. */
  why: string | null;
  /** The form for the launch plan, for who may set it. */
  plan: ((campaign: CampaignRow) => ReactNode) | null;
}) {
  const best = Math.max(
    0,
    ...rows.map((c) => (c.sums ? (roas(c.sums) ?? 0) : 0)),
  );
  return (
    <Frame
      label={`Campaigns, ${periodLabel(period).toLowerCase()}`}
      stack
      heads={[
        ["Campaign", "text"],
        ["Status", "text"],
        ["Launch", "text"],
        ...SUM_HEADS,
      ]}
    >
      {rows.map((c) => {
        const label = c.name ?? c.external_id;
        const anchor = `row:${c.id}`;
        return (
          <tr
            key={c.id}
            data-campaign={c.id}
            data-remark-anchor={keyId({
              recordType: "ad_account",
              recordId: a.id,
              pageKey: null,
              anchor,
            })}
            className="group/badge"
          >
            <th scope="row" className={cn(TD, NAME, "font-medium")}>
              {label}
              <span className="mt-1 flex flex-wrap items-center gap-2 font-normal">
                {c.priority ? <Chip tone="info">Priority</Chip> : null}
                <ThreadBadge
                  recordType="ad_account"
                  recordId={a.id}
                  anchor={anchor}
                  label={`Campaign ${label}`}
                  startPageKey="ads"
                  goTo={`${BASE}/${a.id}`}
                  place="Performance ads"
                  follows
                />
                {/* Google's own link would need a number we do not have. */}
                {a.platform === "meta" ? (
                  <a
                    href={platformLink(a, c.external_id).href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open ${label} in Ads Manager (opens in a new tab)`}
                    className={cn(TEXT_LINK, "text-xs")}
                  >
                    Ads Manager
                  </a>
                ) : null}
              </span>
            </th>
            <td data-l="Status" className={cn(TD, "whitespace-nowrap")}>
              {statusWords(c.status)}
            </td>
            <td data-l="Launch" className={cn(TD, "whitespace-nowrap")}>
              {c.launched_on
                ? `Started ${formatDate(c.launched_on)}`
                : "Start not known"}
              <span className={NOTE}>
                {c.planned_launch_on
                  ? `Planned ${formatDate(c.planned_launch_on)}`
                  : "No planned day"}
              </span>
              {plan ? plan(c) : null}
            </td>
            <SumCells
              sums={c.sums}
              account={a}
              best={best}
              why={why ?? (c.sums ? null : "Did not run")}
            />
          </tr>
        );
      })}
    </Frame>
  );
}

/** Its row says when Studio was asked, or what became of it (docs/02 F9). */
function AskedLine({ asked }: { asked: Asked }) {
  const day = formatDate(asked.created_at);
  return (
    <Link
      href={`/handoffs/${asked.id}`}
      data-asked={asked.status}
      className={cn(TEXT_LINK, "text-[13px]")}
    >
      {isEnded(asked)
        ? `The request of ${day} was closed: no longer needed`
        : asked.status === "declined"
          ? `Studio declined the request of ${day}`
          : asked.status === "done"
            ? `Studio finished the request of ${day}`
            : asked.status === "accepted"
              ? `Asked ${day}, accepted`
              : `Asked ${day}`}
    </Link>
  );
}

/** The ads that ran lately: what they cost, what they brought, and whether people are tired of them (P:1344). */
export function AdsTable({
  account: a,
  rows,
  alerts,
  link,
  asked,
  ask,
}: {
  account: Account;
  rows: Ad[];
  alerts: ReadonlyMap<string, AlertBadgeCount>;
  /** The form that links an ad to its Studio item; null for who may not. */
  link?: ((ad: Ad) => ReactNode) | null;
  /** The newest request to Studio for an ad. */
  asked: ReadonlyMap<string, Asked>;
  /** The form that asks Studio for a new ad; null for who may not. */
  ask?: ((ad: Ad) => ReactNode) | null;
}) {
  return (
    <Table label="Ads" stack>
      <thead>
        <tr>
          <Th>Ad</Th>
          <Th>Format</Th>
          <Th num>Spend, 28 days</Th>
          <Th num>Results, 28 days</Th>
          <Th num>Cost per result</Th>
          <Th num>CTR, 28 days</Th>
          <Th>Signs of fatigue, last 7 days</Th>
          <Th>Status</Th>
          <Th>
            <span className="sr-only">Replacement</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((ad) => {
          const label = ad.name ?? ad.external_ad_id;
          const request = asked.get(ad.id);
          const open =
            request?.status === "requested" || request?.status === "accepted";
          return (
            <tr
              key={ad.id}
              data-ad={ad.id}
              data-remark-anchor={keyId({
                recordType: "ad_creative",
                recordId: ad.id,
                pageKey: null,
                anchor: null,
              })}
            >
              <th scope="row" className={cn(NAME, "text-left font-medium")}>
                {label} <AlertBadge label={label} count={alerts.get(ad.id)} />
                <span className={NOTE}>
                  {ad.studio_item ? (
                    <>
                      Made from{" "}
                      <Link
                        href={`/studio/${ad.studio_item.id}`}
                        className={TEXT_LINK}
                      >
                        {ad.studio_item.title}
                      </Link>
                    </>
                  ) : ad.studio_item_id ? (
                    "Made from a Studio item hidden from you"
                  ) : (
                    "Not linked to a Studio item"
                  )}
                </span>
                {link ? <div className="font-normal">{link(ad)}</div> : null}
              </th>
              <Td l="Format">
                {ad.format
                  ? enumLabel("creative_format", ad.format)
                  : "Not known"}
              </Td>
              <Td num l="Spend">
                {moneyText(a, ad.spend_28d)}
              </Td>
              <Td num l="Results">
                {countText(ad.results_28d)}
              </Td>
              <Td num l="Cost per result">
                {costText(costPer(ad.spend_28d, ad.results_28d))}
              </Td>
              <Td num l="CTR">
                {ad.ctr_28d === null ? "—" : `${ad.ctr_28d.toFixed(2)}%`}
              </Td>
              <Td
                l="Fatigue"
                className="min-w-40"
                data-fatigued={`${ad.fatigued ?? ""}`}
              >
                <span
                  className={
                    ad.fatigued ? "text-status-critical font-medium" : undefined
                  }
                >
                  {fatigueText(ad)}
                </span>
              </Td>
              <Td l="Status">{statusWords(ad.status)}</Td>
              <Td className="min-w-40">
                {request ? <AskedLine asked={request} /> : null}
                {ask && ad.fatigued && !open ? (
                  <div className={request ? "mt-2" : undefined}>{ask(ad)}</div>
                ) : null}
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
