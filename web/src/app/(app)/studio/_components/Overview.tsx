import Link from "next/link";
import { dayText } from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { BarLine } from "@/components/data/Bar";
import { CardGrid, Cols } from "@/components/data/Cols";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { Card, Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { enumLabel, isEnumValue } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import type { StudioMonth } from "../_lib/data";
import {
  type Count,
  countOf,
  countPercent,
  countText,
  countTone,
  outputByService,
  type ReadyItem,
  type Replacement,
  type StudioPackage,
} from "../_lib/overview";
import { AcceptReplacement, DeliverReplacement } from "./ReplacementForms";

const NOTE = "text-muted-foreground text-[13px]";
const LINK = "text-link underline-offset-4 hover:underline";
/** More requests than this are folded: the soonest are on top. */
const SHOWN = 5;

function CountLine({
  label,
  count,
  notes = [],
}: {
  label: string;
  count: Count;
  notes?: (string | null)[];
}) {
  const said = [
    count.behind ? "Behind plan" : null,
    count.delivered !== null && count.uncounted > 0
      ? `${count.uncounted} ${count.uncounted === 1 ? "line" : "lines"} not counted yet`
      : null,
    ...notes,
  ].filter(Boolean);
  return (
    <>
      <BarLine
        label={<span className="wrap-anywhere">{label}</span>}
        percent={countPercent(count)}
        tone={countTone(count)}
        text={countText(count)}
      />
      {said.length > 0 ? (
        <p className={`${NOTE} pb-1`}>{said.join(" · ")}</p>
      ) : null}
    </>
  );
}

function Output({ month }: { month: StudioMonth }) {
  const services = outputByService(month.lines);
  if (services.length === 0)
    return (
      <p className={NOTE}>
        No brand that you see has a Studio line in its scope this month. The
        lines come from the signed SOWs.
      </p>
    );
  return (
    <>
      <ul aria-label="Output this month by service">
        {services.map((service) => (
          <li key={service.key} data-service={service.key}>
            <CountLine label={service.label} count={service} />
          </li>
        ))}
      </ul>
      <p className={NOTE}>
        Delivered of what the signed SOWs plan for the whole month. Finished
        items on the production board count by themselves.
      </p>
    </>
  );
}

const PLATFORM_NAME: Readonly<Record<string, string>> = {
  meta: "Meta Ads",
  google: "Google Ads",
};

function Request({
  row,
  items,
  today,
  files,
}: {
  row: Replacement;
  items: ReadyItem[] | null;
  today: string;
  files: boolean;
}) {
  const late = row.due_on < today;
  const own = items?.filter((item) => item.brand_id === row.brand_id) ?? [];
  const kind = [
    row.format && isEnumValue("creative_format", row.format)
      ? enumLabel("creative_format", row.format)
      : null,
    PLATFORM_NAME[row.platform] ?? null,
  ].filter(Boolean);
  return (
    <li
      data-replacement={row.handoff_id}
      className="flex flex-col gap-1.5 py-3 text-sm first:pt-0 last:pb-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <Link
          href={`/handoffs/${row.handoff_id}`}
          className={`min-w-0 font-medium wrap-anywhere ${LINK}`}
        >
          {brandText(row.brand_id, row.brand_name)}: {row.ad_name}
        </Link>
        <StatusChip enumName="handoff_status" value={row.status} />
      </div>
      {kind.length > 0 ? <p className={NOTE}>{kind.join(" · ")}</p> : null}
      <p className={NOTE}>
        Asked {formatDate(row.asked_at)} by {row.asked_by ?? "someone"},{" "}
        {row.from_department}
      </p>
      <p
        className={
          late ? "text-status-critical text-[13px] font-medium" : "text-[13px]"
        }
      >
        Needed by {dayText(row.due_on)}
        {late ? ", late" : ""}
      </p>
      {row.may === null ? (
        <p className={NOTE}>
          What you may do here could not be checked. Open the request to go on.
        </p>
      ) : !row.may ? null : row.status === "requested" ? (
        <AcceptReplacement id={row.handoff_id} name={row.ad_name} />
      ) : items === null ? (
        <p role="alert" className="text-[13px]">
          The finished items could not be loaded. Reload the page to try again.
        </p>
      ) : own.length > 0 ? (
        <DeliverReplacement
          id={row.handoff_id}
          name={row.ad_name}
          to={row.from_department}
          items={own.map((item) => ({
            id: item.id,
            label: `${item.title}, ${dayText(item.delivered_on, "day not recorded")}`,
          }))}
          due={late ? today : row.due_on}
        />
      ) : (
        <p className={NOTE}>
          No finished item of this brand yet. Make the new ad on the{" "}
          <Link
            href={`/studio?brand=${row.brand_id}`}
            className="text-link underline underline-offset-4"
          >
            production board
          </Link>
          {files ? (
            <>
              {" "}
              (
              <Link
                href={`/studio/new?brand=${row.brand_id}`}
                className="text-link underline underline-offset-4"
              >
                add an item
              </Link>
              )
            </>
          ) : null}
          . Once it is delivered and its files are checked, you close the
          request here with it.
        </p>
      )}
    </li>
  );
}

function Requests({
  rows,
  ...rest
}: {
  rows: Replacement[] | null;
  items: ReadyItem[] | null;
  today: string;
  files: boolean;
}) {
  if (rows === null)
    return (
      <p role="alert" className="text-sm">
        The requests could not be loaded. Reload the page to try again.
      </p>
    );
  if (rows.length === 0)
    return (
      <p className={NOTE}>
        No open request that you can see. A tired ad on an account&apos;s page
        under Performance ads has the button Ask Studio to replace.
      </p>
    );
  const list = (some: Replacement[], label: string) => (
    <ul aria-label={label} className="flex flex-col divide-y">
      {some.map((row) => (
        <Request key={row.handoff_id} row={row} {...rest} />
      ))}
    </ul>
  );
  const more = rows.slice(SHOWN);
  return (
    <>
      {list(rows.slice(0, SHOWN), "Ads to replace")}
      {more.length > 0 ? (
        <details>
          <summary className={`cursor-pointer text-sm ${LINK}`}>
            {more.length} more
          </summary>
          <div className="mt-3">{list(more, "More ads to replace")}</div>
        </details>
      ) : null}
    </>
  );
}

function PackageCard({
  brand,
  alerts,
}: {
  brand: StudioPackage;
  alerts: Map<string, AlertBadgeCount>;
}) {
  const path = `/brands/${encodeURIComponent(brand.slug)}`;
  return (
    <Card>
      <div
        data-package={brand.brand_id}
        className="flex flex-wrap items-start justify-between gap-2"
      >
        <h3 className="min-w-0 text-base font-semibold wrap-anywhere">
          <Link
            href={`${path}?tab=scope`}
            className="underline-offset-4 hover:underline"
          >
            {brand.name}
          </Link>
        </h3>
        <ThreadBadge
          recordType="brand"
          recordId={brand.brand_id}
          label={brand.name}
          startPageKey="studio"
          goTo={path}
          place="Kiganto Studio"
        />
      </div>
      <p className={`${NOTE} -mt-1.5`}>
        {brand.notTaken === null
          ? "What this brand has not taken could not be loaded."
          : brand.notTaken.length === 0
            ? "Takes every Studio service."
            : `Not taken: ${brand.notTaken.join(", ")}`}
      </p>
      <ul aria-label={`Studio package of ${brand.name}`}>
        {brand.lines.map((line) => (
          <li key={line.id} data-package-line={line.id}>
            <CountLine
              label={line.deliverable}
              count={{
                ...countOf([{ ...line, replaced: false }]),
                uncounted: 0,
              }}
              notes={[line.replaced ? "Earlier scope, replaced" : null]}
            />
            <AlertBadge
              label={`${line.deliverable} for ${brand.name}`}
              count={alerts.get(line.id)}
              className="mb-1"
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What Studio owes this month, for all brands the reader opens (prototype P:1391-1396). */
export function StudioOverview({
  month,
  replacements,
  items,
  days,
  alerts,
  today,
  files,
}: {
  month: StudioMonth | null;
  replacements: Replacement[] | null;
  items: ReadyItem[] | null;
  /** Working days to replace a tired ad (settings). */
  days: number | null;
  alerts: Map<string, AlertBadgeCount>;
  today: string;
  /** Sees New item. */
  files: boolean;
}) {
  return (
    <>
      <Cols
        className="gap-9 lg:gap-x-5"
        main={
          <Section id="studio-output" title="Output this month by service">
            {month ? (
              <Output month={month} />
            ) : (
              <p role="alert" className="text-sm">
                The output could not be loaded. Reload the page to try again.
              </p>
            )}
          </Section>
        }
        side={
          <Section
            id="studio-replacements"
            title="Creative replacement requests"
            lede={
              days === null
                ? null
                : `A tired ad is replaced within ${days} working ${days === 1 ? "day" : "days"} of its alert.`
            }
          >
            <Requests
              rows={replacements}
              items={items}
              today={today}
              files={files}
            />
          </Section>
        }
      />
      <Section
        id="studio-packages"
        title="Packages by brand"
        card={false}
        action={
          <Link
            href="/studio?tab=board"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Production board
          </Link>
        }
      >
        {month === null ? (
          <ErrorState description="The packages could not be loaded. Try again in a moment." />
        ) : month.packages.length === 0 ? (
          <EmptyState title="No Studio packages this month" headingLevel={3}>
            A brand shows here once its signed SOW has a line that Studio
            delivers.
          </EmptyState>
        ) : (
          <CardGrid label="Packages by brand" size="wide">
            {month.packages.map((brand) => (
              <PackageCard key={brand.brand_id} brand={brand} alerts={alerts} />
            ))}
          </CardGrid>
        )}
      </Section>
    </>
  );
}
