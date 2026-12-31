import Link from "next/link";
import type { ReactNode } from "react";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { Bar } from "@/components/data/Bar";
import { Chip } from "@/components/data/Chip";
import { Cols } from "@/components/data/Cols";
import { Figure, Figures } from "@/components/data/Figures";
import {
  type ChipLink,
  LinkChips,
  PlatformMark,
} from "@/components/data/LinkChips";
import { Card, Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { BEHIND_TEXT } from "@/components/threads/behind-text";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { enumLabel } from "@/lib/enums";
import {
  formatRupees,
  formatRupeesCompact,
  formatRupeesShort,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Day } from "../_lib/data";
import {
  accountLabel,
  costPer,
  costText,
  countText,
  ctr,
  needsFixing,
  pctText,
  type Platform,
  PLATFORM,
  platformLink,
  roas,
  roasText,
} from "../_lib/model";
import {
  type BrandNow,
  capPct,
  type Now,
  objectives,
  ofPlatform,
  partNote,
  readNote,
  type Today,
  todayOf,
  type Verdict,
  verdict,
} from "../_lib/today";
import { SpendChart } from "./spend-chart";
import { AccountBadge, CapCell, lastRead, PaceCell, TEXT_LINK } from "./tables";

const BASE = "/agency/ads";
const NOTE = "text-muted-foreground block text-xs font-normal";
export const PLATFORMS: readonly Platform[] = ["meta", "google"];
const PAGE: Record<Platform, string> = {
  meta: "Meta Ads",
  google: "Google Ads",
};
const MARK = { meta: "meta_ads_manager", google: "google_ads" } as const;

/** Every platform the page can show: its name in the menu. */
export const platformPage = (platform: Platform): string => PAGE[platform];

/** A number of today, or why there is none. `text`: null is not known, "—" is that nothing came yet. */
const shown = (today: Today, text: string | null) =>
  today.read === 0
    ? {
        words:
          today.accounts === 0
            ? "No accounts"
            : today.failed
              ? "Could not be loaded"
              : "Not read today",
      }
    : text === null
      ? { words: today.failed ? "Could not be loaded" : "Not known" }
      : text === "—"
        ? { words: "None yet" }
        : { value: text };

export const resultsOf = (today: Today) =>
  (today.sums?.results ?? null) === null
    ? null
    : countText(today.sums!.results);
/** Never over accounts with different objectives: their results are not the same thing. */
export const costOf = (today: Today) =>
  today.mixed
    ? MIXED
    : (today.sums?.results ?? null) === null || today.sums!.spend === null
      ? null
      : costText(costPer(today.sums!.spend, today.sums!.results));
export const roasOf = (today: Today) =>
  (today.sales?.revenue ?? null) === null ? null : roasText(roas(today.sales!));
const MIXED = "Mixed";
/** In a table, where there is no number. */
export const gap = (today: Today) => (today.failed ? "Not loaded" : "—");

function RoasFigure({ today, label }: { today: Today; label: string }) {
  return (
    <Figure
      {...(today.read > 0 && today.salesAccounts === 0
        ? { words: "No sales accounts" }
        : today.read > 0 && today.sales === null && !today.failed
          ? { words: "Not read today" }
          : shown(today, roasOf(today)))}
      label={label}
    />
  );
}

const SpendFigure = ({ today }: { today: Today }) => (
  <Figure
    {...shown(
      today,
      today.spent === null ? null : formatRupeesCompact(today.spent),
    )}
    label="Spend today"
    note={readNote(today)}
    countKey="ads-spend"
  />
);

/** The numbers on top of /agency/ads (P:1322). What Meta and Google count differently has a cell for each. */
export function TodayFigures({ rows }: { rows: readonly Now[] }) {
  const all = todayOf(rows);
  const each = PLATFORMS.map((platform) => ({
    name: PLATFORM[platform],
    today: todayOf(ofPlatform(rows, platform)),
  })).filter(({ today }) => today.accounts > 0);
  const pct = all.cap ? capPct(all.cap) : null;
  return (
    <div className="flex flex-col gap-2">
      <Figures label="Ads today">
        <SpendFigure today={all} />
        <Figure
          {...(pct === null
            ? { words: all.read === 0 ? "Not read today" : "No cap set" }
            : { value: `${pct}%` })}
          tone={pct !== null && pct >= 100 ? "critical" : "neutral"}
          label={
            all.cap
              ? `of daily caps (${formatRupeesCompact(all.cap.amount)})`
              : "of daily caps"
          }
          note={
            all.cap && all.noCap > 0 ? `Without ${all.noCap} with no cap` : null
          }
        />
        {each.map(({ name, today }) => (
          <Figure
            key={`results ${name}`}
            {...shown(today, resultsOf(today))}
            label={`Results, ${name}`}
            note={partNote(today)}
          />
        ))}
        {each.map(({ name, today }) => (
          <RoasFigure
            key={`roas ${name}`}
            today={today}
            label={`ROAS, ${name}`}
          />
        ))}
      </Figures>
      <TodayNote foreign={all.foreign} />
    </div>
  );
}

function TodayNote({ foreign }: { foreign: number }) {
  return (
    <p className="text-muted-foreground max-w-[90ch] text-xs">
      Today is not over: sales and leads are still added, up to 7 days later at
      Meta and 30 days or more at Google Ads, so ROAS starts low. The two count
      results differently, so their results are not added together.
      {foreign > 0
        ? ` Not in these numbers: ${foreign} ${foreign === 1 ? "account" : "accounts"} not in rupees.`
        : ""}
    </p>
  );
}

/** The two ways on, to every account of one platform (P:1351). */
export function PlatformTiles({ rows }: { rows: readonly Now[] }) {
  return (
    <ul
      role="list"
      aria-label="Platforms"
      className="grid gap-4 md:grid-cols-2"
    >
      {PLATFORMS.map((platform) => {
        const mine = ofPlatform(rows, platform);
        const today = todayOf(mine);
        const fix = mine.filter((row) => needsFixing(row.account)).length;
        const click =
          today.sums && costPer(today.sums.spend, today.sums.clicks);
        const result =
          today.sums && !today.mixed
            ? costPer(today.sums.spend, today.sums.results)
            : null;
        const part = partNote(today);
        return (
          <li key={platform}>
            <Link
              href={`${BASE}/${platform}`}
              data-platform-tile={platform}
              className="bg-card hover:bg-surface-2 flex h-full items-center gap-3 rounded-xl border p-5 text-sm transition-colors"
            >
              <PlatformMark kind={MARK[platform]} />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold">
                  {PAGE[platform]}
                </span>{" "}
                <span className="text-muted-foreground block text-[13px]">
                  {mine.length === 0 ? (
                    "No accounts"
                  ) : (
                    <>
                      {count(brands(mine), "brand")} ·{" "}
                      {today.spent === null
                        ? today.failed
                          ? "could not be loaded"
                          : "not read today"
                        : `${formatRupeesCompact(today.spent)} spent today`}
                      {part ? ` · ${part}` : null}
                      {fix > 0 ? (
                        <>
                          {" "}
                          ·{" "}
                          <span className="text-status-critical">
                            {fix} to fix
                          </span>
                        </>
                      ) : null}
                    </>
                  )}
                </span>{" "}
                {result || click ? (
                  <span className="text-muted-foreground block text-[13px]">
                    {[
                      result ? `${costText(result)} a result` : null,
                      click ? `${costText(click)} a click` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                ) : null}
              </span>
              <span className="text-muted-foreground hidden text-[13px] sm:inline">
                Every account <span aria-hidden="true">→</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const brands = (rows: readonly Now[]) =>
  new Set(rows.map((row) => row.account.brand_id)).size;
export const count = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

/** The numbers on top of one platform's page (P:1360). */
export function PlatformFigures({
  rows,
  platform,
}: {
  rows: readonly Now[];
  platform: Platform;
}) {
  const today = todayOf(rows);
  const fix = rows.filter((row) => needsFixing(row.account)).length;
  return (
    <div className="flex flex-col gap-2">
      <Figures label={`${PAGE[platform]} today`}>
        <Figure
          value={brands(rows)}
          label={`Brands on ${PAGE[platform]}`}
          note={count(rows.length, "account")}
        />
        <SpendFigure today={today} />
        <Figure {...shown(today, resultsOf(today))} label="Results today" />
        <Figure
          {...(today.mixed
            ? { words: "Objectives differ" }
            : shown(today, costOf(today)))}
          label="Cost per result"
          note={today.mixed ? "Not one cost for sales and other results" : null}
        />
        <RoasFigure today={today} label="ROAS, sales accounts" />
        <Figure
          value={fix}
          tone="critical"
          label="Accounts to fix"
          href={fix > 0 ? `${BASE}/${platform}?show=fix` : undefined}
          countKey="ads-to-fix"
        />
      </Figures>
      <TodayNote foreign={today.foreign} />
    </div>
  );
}

// ------------------------------------------------------------------ rows

export function VerdictCell({ verdict: v }: { verdict: Verdict }) {
  return (
    <>
      <Chip tone={v.tone} alarm={v.alarm}>
        {v.word}
      </Chip>
      {v.note ? <span className={cn(NOTE, "mt-0.5")}>{v.note}</span> : null}
    </>
  );
}

/** "₹52.8K / ₹60K". Two that look alike when short stand in full: nearly the cap is not the cap. */
export function ofText(spent: number, cap: number): string {
  const [a, b] = [formatRupeesShort(spent), formatRupeesShort(cap)];
  return a === b && spent !== cap
    ? `${formatRupees(spent, { paise: "never" })} / ${formatRupees(cap, { paise: "never" })}`
    : `${a} / ${b}`;
}

/** Spent and allowed today, with a bar in the colour of the alerts' limits. */
export function SpendOfCap({ rows }: { rows: readonly Now[] }) {
  const today = todayOf(rows);
  if (today.spent === null)
    return (
      <>
        {today.accounts === 0
          ? "Not in rupees"
          : today.failed
            ? "Could not be loaded"
            : "Not read today"}
      </>
    );
  const spent = formatRupeesShort(today.spent);
  const part = partNote(today);
  if (!today.cap || today.cap.spent !== today.spent)
    return (
      <>
        {spent}
        <span className={NOTE}>
          {today.cap
            ? `${count(today.noCap, "account")} without a cap`
            : "No cap set"}
        </span>
        {part ? <span className={NOTE}>{part}</span> : null}
      </>
    );
  const pct = capPct(today.cap);
  const at = (state: "over" | "near") =>
    rows.some((row) => row.spent !== null && row.state?.cap_state === state);
  return (
    <>
      <span className="whitespace-nowrap">
        {ofText(today.cap.spent, today.cap.amount)}
      </span>
      <span className="sr-only">, {pct}% of the cap</span>
      <Bar
        percent={pct}
        tone={
          pct >= 100 || at("over")
            ? "critical"
            : at("near")
              ? "attention"
              : "accent"
        }
        className="mt-1"
      />
      {part ? <span className={NOTE}>{part}</span> : null}
    </>
  );
}

/** One line for each platform the brand is on, its name before the number. */
function Lines({
  by,
  text,
  named = false,
}: {
  by: readonly { platform: Platform; today: Today }[];
  text: (today: Today) => string | null;
  /** The first of the columns: the lines beside it are in the same order, so there the names are only read out (and shown on a phone). */
  named?: boolean;
}) {
  return by.map(({ platform, today }) => (
    <span key={platform} className="block whitespace-nowrap">
      <span
        className={cn(
          "text-muted-foreground text-xs",
          !named && "min-[601px]:sr-only",
        )}
      >
        {platform === "meta" ? "Meta" : "Google"}
      </span>{" "}
      {text(today) ?? gap(today)}
    </span>
  ));
}

/** The account at its platform, in a new tab. Two or more of them: our own list. */
function OpenAt({
  name,
  platform,
  rows,
}: {
  name: string;
  platform: Platform;
  rows: readonly Now[];
}) {
  if (rows.length === 0) return null;
  const word = platform === "meta" ? "Meta" : "Google";
  const look = buttonVariants({ variant: "outline", size: "sm" });
  if (rows.length > 1)
    return (
      <Link
        href={`${BASE}/${platform}?q=${encodeURIComponent(name)}`}
        className={look}
      >
        {word} ({rows.length}){" "}
        <span className="sr-only">accounts of {name}</span>
      </Link>
    );
  return (
    <a
      href={platformLink(rows[0].account).href}
      target="_blank"
      rel="noopener noreferrer"
      className={look}
    >
      {word} <span aria-hidden="true">↗</span>
      <span className="sr-only">
        {platform === "meta"
          ? `: ${name} in Ads Manager`
          : `: the account list of Google Ads, for ${name}`}{" "}
        (opens in a new tab)
      </span>
    </a>
  );
}

/** Every brand today, one line each (P:1333). Its name opens the brand below the table. */
export function BrandsTable({
  brands: list,
  open,
  hrefOf,
}: {
  brands: readonly BrandNow[];
  /** The brand that is open now. */
  open: string | null;
  hrefOf: (id: string) => string;
}) {
  return (
    <Table label="Every brand today" stack>
      <thead>
        <tr>
          <Th>Brand</Th>
          <Th num>Spend / cap</Th>
          <Th num>Meta</Th>
          <Th num>Google</Th>
          <Th num>Results</Th>
          <Th num>Cost per result</Th>
          <Th num>CTR</Th>
          <Th num>ROAS</Th>
          <Th>Status</Th>
          <Th>Open</Th>
        </tr>
      </thead>
      <tbody>
        {list.map((brand) => {
          const by = PLATFORMS.map((platform) => {
            const rows = ofPlatform(brand.rows, platform);
            return { platform, rows, today: todayOf(rows) };
          }).filter(({ rows }) => rows.length > 0);
          const spent = (platform: Platform) => {
            const found = by.find((p) => p.platform === platform);
            if (!found) return "—";
            const { accounts, failed, read, spent } = found.today;
            if (spent === null)
              return accounts === 0
                ? "Not in rupees"
                : failed
                  ? "Not loaded"
                  : "Not read";
            return (
              <>
                {formatRupeesShort(spent)}
                {read < accounts ? (
                  <span className={NOTE}>
                    {accounts - read} of {accounts} not read
                  </span>
                ) : null}
              </>
            );
          };
          return (
            <tr
              key={brand.id}
              data-brand-today={brand.id}
              className={cn("group/badge", brand.id === open && "bg-surface-2")}
            >
              <th scope="row" className="min-w-36 text-left font-normal">
                <Link
                  href={hrefOf(brand.id)}
                  aria-current={brand.id === open ? "true" : undefined}
                  className="text-link font-medium underline-offset-4 hover:underline"
                >
                  {brand.name}
                </Link>{" "}
                {brand.slug ? (
                  <span className={BEHIND_TEXT}>
                    <ThreadBadge
                      recordType="brand"
                      recordId={brand.id}
                      label={brand.name}
                      startPageKey="ads"
                      goTo={`/brands/${encodeURIComponent(brand.slug)}?tab=ads`}
                      place="Performance ads"
                      follows
                    />
                  </span>
                ) : null}
                <span className={NOTE}>{objectiveWords(brand.rows)}</span>
              </th>
              <Td num l="Spend / cap" className="min-w-32">
                <SpendOfCap rows={brand.rows} />
              </Td>
              <Td num l="Meta">
                {spent("meta")}
              </Td>
              <Td num l="Google">
                {spent("google")}
              </Td>
              <Td num l="Results">
                <Lines by={by} text={resultsOf} named />
              </Td>
              <Td num l="Cost per result">
                <Lines by={by} text={costOf} />
              </Td>
              <Td num l="CTR">
                <Lines
                  by={by}
                  text={(today) => today.sums && pctText(ctr(today.sums))}
                />
              </Td>
              <Td num l="ROAS">
                <Lines by={by} text={roasOf} />
              </Td>
              <Td l="Status">
                <VerdictCell verdict={verdict(brand.rows)} />
              </Td>
              <Td l="Open">
                <span className="flex flex-wrap items-center gap-1.5">
                  {by.map(({ platform, rows }) => (
                    <OpenAt
                      key={platform}
                      name={brand.name}
                      platform={platform}
                      rows={rows}
                    />
                  ))}
                </span>
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

function objectiveWords(rows: readonly Now[]): string {
  const words = objectives(rows).map((objective) =>
    objective ? enumLabel("ad_objective", objective) : null,
  );
  const known = words.filter((word) => word !== null);
  return known.length === 0
    ? "No objective set"
    : `${known.join(" and ")} objective`;
}

// ------------------------------------------------------------------ one brand

/** The brand that is open: its links, its accounts and what it spent (P:1334-1339). */
export function BrandPanel({
  brand,
  links,
  days,
  today,
  alerts,
}: {
  brand: BrandNow;
  links: readonly ChipLink[];
  days: readonly Day[] | null;
  today: string;
  alerts: ReadonlyMap<string, AlertBadgeCount>;
}) {
  return (
    <Section
      id="ads-brand"
      title={brand.name}
      card={false}
      action={
        brand.slug ? (
          <Link
            href={`/brands/${encodeURIComponent(brand.slug)}?tab=ads`}
            className={cn("text-sm", TEXT_LINK)}
          >
            The brand&apos;s own page
          </Link>
        ) : null
      }
    >
      <LinkChips label={`Links of ${brand.name}`} links={links} />
      <Cols
        split="1:1"
        equal
        main={
          <Card>
            <h3 className="text-base font-semibold">Accounts</h3>
            <p className="text-muted-foreground -mt-2 text-[13px]">
              Open an account for its cap, its campaigns, its ads and the change
              log.
            </p>
            <ul
              role="list"
              aria-label={`Ad accounts of ${brand.name}`}
              className="divide-y"
            >
              {brand.rows.map(({ account: a, state }) => (
                <li key={a.id} className="flex flex-col gap-2 py-3 text-sm">
                  <span className="group/badge flex flex-wrap items-center gap-2">
                    <Link
                      href={`${BASE}/${a.id}`}
                      className={cn(TEXT_LINK, "font-medium wrap-anywhere")}
                    >
                      {accountLabel(a)}
                    </Link>
                    {a.connection_status &&
                    a.connection_status !== "connected" ? (
                      <StatusChip
                        enumName="connection_status"
                        value={a.connection_status}
                      />
                    ) : null}
                    <AlertBadge
                      label={accountLabel(a)}
                      count={alerts.get(a.id)}
                    />
                    <AccountBadge account={a} />
                  </span>
                  <dl className="grid gap-3 sm:grid-cols-2">
                    <Pair term="Today against the cap">
                      <CapCell account={a} state={state} />
                    </Pair>
                    <Pair term="This month against the budget">
                      <PaceCell account={a} state={state} />
                    </Pair>
                  </dl>
                  <span className="text-muted-foreground text-xs">
                    {PLATFORM[a.platform]}. {lastRead(a, state)}.
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        }
        side={
          <Card>
            <h3 className="text-base font-semibold">Spend, last 14 days</h3>
            <SpendChart rows={brand.rows} days={days} today={today} />
          </Card>
        }
      />
    </Section>
  );
}

export function Pair({
  term,
  children,
  ...rest
}: {
  term: string;
  children: ReactNode;
} & { [data: `data-${string}`]: string | undefined }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground mb-1 text-xs">{term}</dt>
      <dd {...rest}>{children}</dd>
    </div>
  );
}
