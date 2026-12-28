import Link from "next/link";
import {
  adsAccess,
  costText,
  countText,
  PLATFORM,
  roasText,
} from "@/app/(app)/agency/ads/_lib/model";
import { showsBrandBilling } from "@/app/(app)/billing/_components/BrandBilling";
import {
  DueDate,
  InvoiceBadges,
} from "@/app/(app)/billing/_components/InvoiceTable";
import { billingAccess, canMarkSent } from "@/app/(app)/billing/_lib/access";
import { loadBillingAlerts, loadInvoices } from "@/app/(app)/billing/_lib/data";
import {
  amountDue,
  invoiceName,
  isUnsent,
  monthText,
} from "@/app/(app)/billing/_lib/model";
import { TaskTable } from "@/app/(app)/tasks/_components/TaskList";
import { LIST_LIMIT, loadTaskList } from "@/app/(app)/tasks/_lib/data";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { BarLine } from "@/components/data/Bar";
import { Chip } from "@/components/data/Chip";
import { ErrorState } from "@/components/data/ErrorState";
import { Figure, Figures } from "@/components/data/Figures";
import { Card } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { buttonVariants } from "@/components/ui/button";
import type { Me } from "@/lib/auth/me";
import {
  formatDate,
  formatRupees,
  formatRupeesCompact,
  formatTime,
} from "@/lib/format";
import { type Branch, BRANCHES } from "@/lib/units";
import { cn } from "@/lib/utils";
import { loadDeliverables } from "../[slug]/_components/DeliverablesData";
import {
  type DeliverableRow,
  deliveredTotal,
  lineStatus,
  monthName,
  qty,
} from "../[slug]/_components/DeliverablesModel";
import { istToday } from "../../updates/_lib/dates";
import {
  type AdsToday as Today,
  adsToday,
  brandAccounts,
  loadToday,
  type Why,
} from "../_lib/ads-today";
import { isInternal } from "../_lib/brand";
import type { BrandHeaderData, BrandRecord } from "../_lib/brand-data";
import type { BrandFacts } from "../_lib/list-model";
import { Disclosure } from "./BrandForms";
import { Panel } from "./BrandParts";
import { MarkSent } from "./MarkSent";

/**
 * The blocks of a brand's Overview that show numbers (prototype P:1314 to
 * 1319). Each reads what it needs as the signed-in person and leaves itself
 * out when the person may not read it.
 */

const LINK = "text-link underline underline-offset-4";
const partHref = (slug: string, part: string) =>
  `/brands/${encodeURIComponent(slug)}?tab=${part}`;

const DOT: Readonly<Record<Branch, string>> = {
  agency: "bg-branch-agency",
  studio: "bg-branch-studio",
  ai_studio: "bg-branch-ai",
  tech: "bg-branch-tech",
};

/** The small dot of a branch; its name always stands beside it. */
export function BranchDot({ branch }: { branch: Branch }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "mr-2 inline-block size-2 shrink-0 rounded-full",
        DOT[branch],
      )}
    />
  );
}

// ------------------------------------------------------------------ services

/** "Contract from … , renews …", or what is missing (G-10). Null when this person is not shown contracts. */
export function contractText(
  contracts: BrandHeaderData["contracts"],
): string | null {
  if (contracts === "hidden") return null;
  if (contracts === null) return "Contract could not be loaded";
  const [contract] = contracts;
  if (!contract) return "No contract recorded";
  const renewal = contract.renewal_on ?? contract.end_on;
  return `Contract from ${formatDate(contract.start_on)}, ${
    renewal ? `renews ${formatDate(renewal)}` : "no renewal date"
  }${contracts.length > 1 ? ` (and ${contracts.length - 1} more)` : ""}`;
}

/** What the brand buys from each branch, and for whom reads fees what it pays a month. */
export function ServicesByUnit({
  brand,
  data,
  minimum,
}: {
  brand: Pick<BrandRecord, "kind" | "slug">;
  data: BrandHeaderData;
  /** settings.billing_rules, in paise; null: not known, then nothing is compared. */
  minimum: number | null;
}) {
  const internal = isInternal(brand.kind);
  const contract = internal ? null : contractText(data.contracts);
  const seesFees = !internal && data.contracts !== "hidden";
  const other = (data.services ?? []).filter(
    (s) => !BRANCHES.some((branch) => branch.code === s.unit),
  );
  return (
    <Panel id="brand-services" title="Services by branch" card>
      {data.services === null ? (
        <p role="alert" className="text-sm">
          Services could not be loaded.
        </p>
      ) : (
        <ul className="divide-y text-sm" aria-label="Services by branch">
          {BRANCHES.map(({ code, name }) => {
            const mine = data.services!.filter((s) => s.unit === code);
            return (
              <li
                key={code}
                data-unit={code}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"
              >
                <span className="min-w-0 flex-1 basis-48">
                  <BranchDot branch={code} />
                  <span className="font-medium">{name}</span>{" "}
                  <span className="text-muted-foreground text-[13px]">
                    {mine.length > 0
                      ? mine.map((s) => s.name).join(", ")
                      : "Not taken"}
                  </span>
                </span>
                {seesFees && mine.length > 0 ? (
                  <Fee facts={data.facts} unit={code} minimum={minimum} />
                ) : null}
              </li>
            );
          })}
          {other.length > 0 ? (
            <li className="py-2.5">
              <span className="font-medium">Other services</span>{" "}
              <span className="text-muted-foreground text-[13px]">
                {other.map((s) => s.name).join(", ")}
              </span>
            </li>
          ) : null}
        </ul>
      )}
      {seesFees && data.facts ? <InAll facts={data.facts} /> : null}
      {contract ? (
        <p className="text-muted-foreground text-[13px]" data-brand-contract="">
          {contract}
        </p>
      ) : null}
      {internal ? (
        <p className="text-muted-foreground text-[13px]">
          Kiganto&apos;s own brand: it has no contract and is not billed.
        </p>
      ) : null}
    </Panel>
  );
}

/** What a branch is paid a month, by the rule of the matrix on /brands (brandFacts): only what runs today counts. */
function Fee({
  facts,
  unit,
  minimum,
}: {
  facts: BrandFacts | null;
  unit: Branch;
  minimum: number | null;
}) {
  const quiet = (words: string) => (
    <span className="text-muted-foreground text-[13px]">{words}</span>
  );
  if (!facts) return quiet("The fee could not be loaded");
  const fee = facts.fees.units[unit];
  if (fee === undefined)
    return quiet(
      facts.bought.find((b) => b.service.unit === unit && b.waits)?.waits ??
        "Nothing runs today",
    );
  // The contract has more than its lines say, or a line has no fee.
  if (fee === null)
    return quiet(
      facts.fees.monthly === null
        ? "No monthly fee recorded"
        : "Its share of the fee is not recorded",
    );
  if (fee === 0) return quiet("No monthly fee");
  return (
    <span className="flex flex-wrap items-center gap-2 tabular-nums">
      {formatRupees(fee, { paise: "never" })} a month
      {minimum !== null && fee < minimum ? (
        <Chip tone="attention" data-under-minimum="">
          Under {formatRupees(minimum, { paise: "never" })}
        </Chip>
      ) : null}
    </span>
  );
}

/** The whole fee, when the lines of the branches do not add up to it by themselves. */
function InAll({ facts }: { facts: BrandFacts }) {
  const { monthly, missing, units } = facts.fees;
  const shares = Object.values(units);
  if (monthly === null || (shares.length > 0 && !shares.includes(null)))
    return null;
  return (
    <p className="text-[13px]" data-brand-fee="">
      {formatRupees(monthly, { paise: "never" })} a month in all
      {missing > 0
        ? `, ${missing === 1 ? "1 service" : `${missing} services`} without a fee`
        : ""}
    </p>
  );
}

// ------------------------------------------------------------------ ads

export async function AdsToday({
  me,
  brand,
  buysAds,
}: {
  me: Me;
  brand: Pick<BrandRecord, "id" | "slug">;
  /** It has a live contract line of Performance ads. */
  buysAds: boolean;
}) {
  if (!adsAccess(me.role)) return null;
  const rows = await brandAccounts(brand.id);
  const live = (rows ?? []).filter((row) => !row.account.archived_at);
  if (rows !== null && live.length === 0 && !buysAds) return null;
  const today = adsToday(live, await loadToday(live));
  return (
    <Panel
      id="brand-ads-today"
      title="Ads today"
      action={
        <Link
          href={partHref(brand.slug, "ads")}
          className={cn(LINK, "text-sm")}
        >
          Open the ad accounts
        </Link>
      }
    >
      {rows === null ? (
        <ErrorState description="The ad accounts could not be loaded. Try again in a moment." />
      ) : today === null ? (
        <Card>
          <p className="text-sm">
            No ad account is entered for this brand yet.
          </p>
        </Card>
      ) : (
        <AdsFigures today={today} />
      )}
    </Panel>
  );
}

const accounts = (n: number) => (n === 1 ? "1 account" : `${n} accounts`);

const WHY: Readonly<Record<Why | "no_spend", string>> = {
  failed: "Could not be loaded",
  not_read: "Not read yet today",
  not_known: "Not known",
  no_spend: "Nothing spent yet today",
};

export function AdsFigures({ today }: { today: Today }) {
  const unread = today.failed ? WHY.failed : WHY.not_read;
  const notes = [
    today.at ? `As of ${formatTime(today.at)}.` : null,
    today.notRead.length > 0 && !today.failed
      ? `Not read in the last 3 hours: ${today.notRead.join(", ")}.`
      : null,
    today.otherCurrency > 0
      ? `Not in these figures: ${accounts(today.otherCurrency)} in another currency.`
      : null,
    today.platforms.length > 1
      ? "Meta and Google count results in their own ways, so they are not added up."
      : null,
  ].filter(Boolean);
  return (
    <>
      <Figures label="Ads today">
        <Figure
          value={today.spend === null ? null : formatRupeesCompact(today.spend)}
          words={today.spend === null ? unread : undefined}
          label="Spend today"
          note={
            today.notRead.length > 0 && today.spend !== null
              ? `${accounts(today.notRead.length)} not read`
              : null
          }
        />
        <Figure
          value={today.capPct === null ? null : `${today.capPct}%`}
          words={
            today.capPct !== null
              ? undefined
              : today.spend === null
                ? unread
                : "No daily cap set"
          }
          label={
            today.cap === null
              ? "of the daily caps"
              : `of the daily caps (${formatRupeesCompact(today.cap)})`
          }
          tone={
            today.capState === "over"
              ? "critical"
              : today.capState === "near"
                ? "attention"
                : "neutral"
          }
          note={
            today.noCap > 0 && today.cap !== null
              ? `${accounts(today.noCap)} without a cap`
              : null
          }
        />
        {today.platforms.map((p) => (
          <Figure
            key={p.platform}
            value={p.results === null ? null : countText(p.results)}
            words={p.why ? WHY[p.why] : undefined}
            label={`${PLATFORM[p.platform]} results`}
            note={p.cost === null ? null : `${costText(p.cost)} each`}
          />
        ))}
        {today.platforms.map((p) =>
          p.roas === undefined ? null : (
            <Figure
              key={`roas-${p.platform}`}
              value={p.roas === null ? null : roasText(p.roas)}
              words={p.whyRoas ? WHY[p.whyRoas] : undefined}
              label={`ROAS, ${PLATFORM[p.platform]}`}
            />
          ),
        )}
      </Figures>
      {notes.length > 0 ? (
        <p className="text-muted-foreground text-[13px]">{notes.join(" ")}</p>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ the month

/** This month's lines of the signed SOW as bars, by branch. Services and scope has their details. */
export async function MonthBars({
  brand,
  services,
}: {
  brand: Pick<BrandRecord, "id" | "slug">;
  services: BrandHeaderData["services"];
}) {
  const load = await loadDeliverables(brand.id);
  // Sales Ops do not read the SOW; Services and scope says so.
  if (load.state === "no_access") return null;
  if (load.state === "ok" && load.current.length === 0) return null;
  return (
    <Panel
      id="brand-month"
      title="Delivered this month"
      card={load.state === "ok"}
      lede={
        load.state === "ok"
          ? `${monthName(load.month)}: what the signed SOW plans, counted from the linked work.`
          : undefined
      }
      action={
        <Link
          href={partHref(brand.slug, "scope")}
          className={cn(LINK, "text-sm")}
        >
          Open the scope
        </Link>
      }
    >
      {load.state === "ok" ? (
        <Bars rows={load.current} slug={brand.slug} services={services} />
      ) : (
        <ErrorState description="This month's deliverables could not be loaded. Try again in a moment." />
      )}
    </Panel>
  );
}

export function Bars({
  rows,
  slug,
  services,
}: {
  rows: readonly DeliverableRow[];
  slug: string;
  services: BrandHeaderData["services"];
}) {
  const unitOf = (row: DeliverableRow) =>
    services?.find((s) => s.name === row.service)?.unit ?? null;
  const known = BRANCHES.map(({ code, name }) => ({
    code: code as Branch | null,
    name: name as string,
    rows: rows.filter((row) => unitOf(row) === code),
  }));
  const rest = rows.filter(
    (row) => !BRANCHES.some((branch) => branch.code === unitOf(row)),
  );
  const groups = [
    ...known,
    { code: null, name: "Other lines", rows: rest },
  ].filter((group) => group.rows.length > 0);
  // Alone, the lines of no known branch need no name.
  return groups.map((group) => (
    <div key={group.name} className="flex flex-col gap-1">
      {group.code !== null || groups.length > 1 ? (
        <h3 className="text-[13px] font-semibold">
          {group.code ? <BranchDot branch={group.code} /> : null}
          {group.name}
        </h3>
      ) : null}
      <ul aria-label={`Delivered this month, ${group.name}`}>
        {group.rows.map((row) => {
          const done = deliveredTotal(row);
          const behind = lineStatus(row, true)?.tone === "attention";
          return (
            <li key={row.id} data-month-line={row.sow_item_id}>
              <BarLine
                label={
                  <Link
                    href={`/brands/${encodeURIComponent(slug)}?line=${row.sow_item_id}`}
                    className="wrap-anywhere underline-offset-4 hover:underline"
                  >
                    {row.deliverable}
                  </Link>
                }
                percent={
                  row.delivered_qty === null || !row.planned_qty
                    ? null
                    : (done / row.planned_qty) * 100
                }
                tone={behind ? "attention" : "accent"}
                words
                text={
                  row.delivered_qty === null
                    ? "Not counted yet"
                    : row.planned_qty
                      ? `${qty(done)} of ${qty(row.planned_qty)}${behind ? ", behind" : ""}`
                      : `${qty(done)}, no plan`
                }
              />
            </li>
          );
        })}
      </ul>
    </div>
  ));
}

// ------------------------------------------------------------------ invoices

const LAST = 3;

/** The newest invoices, for who reads them (docs/04 §3 "Contracts and fees"). */
export async function LastInvoices({
  me,
  brand,
  seesFees,
}: {
  me: Me;
  brand: Pick<BrandRecord, "id" | "slug" | "name" | "kind">;
  /** can_see_brand_fees; a list for anybody else would read as "no invoices". */
  seesFees: boolean;
}) {
  if (!seesFees || !showsBrandBilling(me.role, brand.kind)) return null;
  const all = await loadInvoices("all", brand.id);
  const rows = (all ?? []).slice(0, LAST);
  const alerts = await loadBillingAlerts(
    "invoice",
    rows.map((row) => row.id),
  );
  const today = istToday();
  const mark = canMarkSent(billingAccess(me.role));
  return (
    <Panel
      id="brand-invoices"
      title="Invoices"
      action={
        <Link
          href={partHref(brand.slug, "billing")}
          className={cn(LINK, "text-sm")}
        >
          All invoices and contracts
        </Link>
      }
    >
      {all === null ? (
        <ErrorState description="The invoices could not be loaded. Try again in a moment." />
      ) : rows.length === 0 ? (
        <Card>
          <p className="text-sm">
            No invoices yet. They show here once Finance adds or imports them.
          </p>
        </Card>
      ) : (
        <Table label={`Newest invoices of ${brand.name}`} stack>
          <thead>
            <tr>
              <Th>Invoice</Th>
              <Th>Month</Th>
              <Th num>Total with GST</Th>
              <Th>Status</Th>
              <Th>Due</Th>
              <Th>
                <span className="sr-only">Open or change</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const name = invoiceName(row);
              return (
                <tr key={row.id} data-last-invoice={row.id}>
                  <Td l="Invoice">
                    <span className="group/badge block">
                      <Link
                        href={`/billing/${row.id}`}
                        className={cn(LINK, "font-medium")}
                      >
                        {name}
                      </Link>{" "}
                      <InvoiceBadges
                        row={row}
                        alert={alerts.get(row.id)}
                        follows
                      />
                    </span>
                  </Td>
                  <Td l="Month">{monthText(row.period_month)}</Td>
                  <Td l="Total with GST" num>
                    {formatRupees(amountDue(row), { missing: "Not recorded" })}
                  </Td>
                  <Td l="Status">
                    <StatusChip enumName="invoice_status" value={row.status} />
                  </Td>
                  <Td l="Due">
                    <DueDate row={row} today={today} />
                  </Td>
                  <Td>
                    <span className="flex flex-wrap gap-2">
                      {mark && isUnsent(row) ? (
                        <Disclosure label="Mark sent" about={name}>
                          <MarkSent id={row.id} name={name} today={today} />
                        </Disclosure>
                      ) : null}
                      <Link
                        href={`/billing/${row.id}`}
                        aria-label={`Preview ${name}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        Preview
                      </Link>
                    </span>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}

// ------------------------------------------------------------------ tasks

const TASKS = 8;

/** The brand's open tasks this person can see, soonest due first. */
export async function OpenTasks({
  brand,
}: {
  brand: Pick<BrandRecord, "id" | "slug" | "name">;
}) {
  const only = { brand: brand.id, person: null, search: null };
  const [mine, others] = await Promise.all([
    loadTaskList("mine", "open", only),
    loadTaskList("team", "open", only),
  ]);
  const all =
    mine && others
      ? [...mine, ...others].sort((a, b) =>
          a.due_at < b.due_at ? -1 : a.due_at > b.due_at ? 1 : 0,
        )
      : null;
  const rows = (all ?? []).slice(0, TASKS);
  const cut = [mine, others].some((list) => (list?.length ?? 0) >= LIST_LIMIT);
  return (
    <Panel
      id="brand-open-tasks"
      title={`Open tasks for ${brand.name}`}
      action={
        <Link
          href={partHref(brand.slug, "work")}
          className={cn(LINK, "text-sm")}
        >
          All work on the brand
        </Link>
      }
    >
      {all === null ? (
        <ErrorState description="The tasks could not be loaded. Try again in a moment." />
      ) : rows.length === 0 ? (
        <Card>
          <p className="text-sm">No open tasks that you can see.</p>
        </Card>
      ) : (
        <>
          <TaskTable
            rows={rows}
            alerts={await loadAlertBadges(
              "task",
              rows.map((row) => row.id),
            )}
            now={new Date()}
            caption={`Open tasks of ${brand.name}, soonest due first`}
          />
          {all.length > rows.length ? (
            <p className="text-muted-foreground text-[13px]">
              The {rows.length} due soonest of {cut ? "more than " : ""}
              {all.length}.
            </p>
          ) : null}
        </>
      )}
    </Panel>
  );
}
