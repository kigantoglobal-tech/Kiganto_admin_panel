import { Bar } from "@/components/data/Bar";
import { Chip } from "@/components/data/Chip";
import { PackageCheck } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AlertBadge } from "../../../tasks/_shared/AlertBadge";
import { Disclosure } from "../../_components/BrandForms";
import { type DeliverablesLoad, loadDeliverables } from "./DeliverablesData";
import { CorrectionForm } from "./DeliverablesForms";
import {
  correctionText,
  correctionValues,
  deliveredText,
  deliveredTotal,
  type DeliverableRow,
  lineStatus,
  monthName,
  noPlanText,
  periodText,
  qty,
  undatedText,
} from "./DeliverablesModel";
import { IssueFocus } from "./IssuesForms";
import { LoadedScopes } from "./Scopes";

interface Brand {
  id: string;
  slug: string;
  name: string;
  kind: string;
  status: EnumValue<"brand_status">;
}
type Loaded = Extract<DeliverablesLoad, { state: "ok" }>;

/**
 * "This month" (P2-T04, docs/02 F6): what the signed SOW plans for each line,
 * what linked work delivered, the Team Lead's correction and what is behind;
 * then the months before. No prices. `lineParam` is the page's ?line=<SOW line
 * id>, which the deliverables_behind alert and remarks link to.
 */
export async function DeliverablesSection({
  brand,
  lineParam,
}: {
  brand: Brand;
  lineParam?: string;
}) {
  const me = await requireMe();
  const load = await loadDeliverables(brand.id);
  return (
    <section
      id="deliverables"
      aria-labelledby="deliverables-heading"
      data-section=""
      className="flex flex-col gap-4"
      data-deliverables={load.state}
    >
      <div className="flex flex-col gap-1">
        <h2 id="deliverables-heading" className="text-lg font-semibold">
          This month
        </h2>
        {load.state === "ok" ? (
          <p className="text-muted-foreground max-w-2xl text-sm">
            {monthName(load.month)}: what the signed SOW plans and what was
            delivered. Published content, delivered Studio items and closed
            tasks linked to a line are counted by themselves. Press a line to
            see how.
          </p>
        ) : null}
      </div>
      {load.state === "no_access" ? (
        <NoAccess title="You do not have access to the deliverables">
          They are shown to the people who can read the brand&apos;s SOW.
        </NoAccess>
      ) : load.state === "error" ? (
        <ErrorState description="The deliverables could not be loaded. Try again in a moment." />
      ) : (
        <>
          <Months brand={brand} load={load} focus={lineParam?.toLowerCase()} />
          <LoadedScopes
            scopes={load.loaded}
            role={me.role}
            today={load.today}
            besideDeal={load.sows.some(
              (s) =>
                s.opportunity_id &&
                s.status === "signed" &&
                (!s.end_on || s.end_on >= load.today),
            )}
          />
        </>
      )}
    </section>
  );
}

function Months({
  brand,
  load,
  focus,
}: {
  brand: Brand;
  load: Loaded;
  focus?: string;
}) {
  // A line has one remark badge and one place a link leads to: its newest month.
  const all = [load.current, ...load.earlier.map((m) => m.rows)].flat();
  const isNewest = (row: DeliverableRow) =>
    all.find((other) => other.sow_item_id === row.sow_item_id) === row;
  const list = (rows: DeliverableRow[], month: string) => (
    <ul
      aria-label={`Deliverables, ${monthName(month)}`}
      className="bg-card divide-y rounded-xl border px-2 py-1"
    >
      {rows.map((row) => (
        <Line
          key={row.id}
          brand={brand}
          row={row}
          load={load}
          first={isNewest(row)}
          focused={isNewest(row) && row.sow_item_id === focus}
        />
      ))}
    </ul>
  );
  const empty = noPlanText(brand, load.sows, load.today);
  const focusedMonth = all.find((row) => row.sow_item_id === focus)?.month;
  return (
    <>
      {load.current.length === 0 ? (
        <EmptyState title={empty.title} headingLevel={3} icon={PackageCheck}>
          {empty.text}
        </EmptyState>
      ) : (
        list(load.current, load.month)
      )}
      {focus && !focusedMonth ? (
        <p role="status" className="text-muted-foreground text-sm">
          The SOW line in the link has no plan in the last months.
        </p>
      ) : null}
      {load.earlier.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Earlier months</h3>
          {load.earlier.map(({ month, rows }) => (
            <details key={month} open={month === focusedMonth}>
              <summary className="focus-visible:ring-ring/50 w-fit cursor-pointer rounded text-sm font-medium outline-none focus-visible:ring-3">
                {monthName(month)}
                <span className="text-muted-foreground font-normal">
                  {" "}
                  · {monthSummary(rows)}
                </span>
              </summary>
              <div className="mt-3">{list(rows, month)}</div>
            </details>
          ))}
        </div>
      ) : null}
      {focusedMonth ? <IssueFocus elementId={`line-${focus}`} /> : null}
    </>
  );
}

function monthSummary(rows: DeliverableRow[]): string {
  const short = rows.filter(
    (row) => lineStatus(row, false)?.tone === "attention",
  ).length;
  const lines = `${rows.length} ${rows.length === 1 ? "line" : "lines"}`;
  return short ? `${lines}, ${short} short` : lines;
}

function Line({
  brand,
  row,
  load,
  first,
  focused,
}: {
  brand: Brand;
  row: DeliverableRow;
  load: Loaded;
  first: boolean;
  focused: boolean;
}) {
  const isCurrent = row.month === load.month;
  const status = lineStatus(row, isCurrent);
  const period = periodText(
    row,
    load.today,
    load.loaded.find((s) => s.imported_on === row.from_day)?.imported_on,
  );
  const undated = undatedText(row.undated);
  // Under "Earlier months" (h3) one level lower than under "This month" (h2).
  const Name = isCurrent ? "h3" : "h4";
  const anchor = `sow_item:${row.sow_item_id}`;
  const name = `${row.deliverable}, ${monthName(row.month)}`;
  const percent =
    row.delivered_qty === null || !row.planned_qty
      ? null
      : (deliveredTotal(row) / row.planned_qty) * 100;
  return (
    <li
      id={first ? `line-${row.sow_item_id}` : undefined}
      data-line={row.behind ? "behind" : "ok"}
      data-remark-anchor={
        first
          ? keyId({
              recordType: "brand",
              recordId: brand.id,
              pageKey: null,
              anchor,
            })
          : undefined
      }
      className={cn(
        "group/badge flex min-w-0 items-start gap-2 px-2 py-1.5 text-sm",
        focused && "ring-ring rounded-lg ring-2",
      )}
    >
      {/* The bar is the line; a press shows how it was counted. */}
      <details open={focused} className="min-w-0 flex-1">
        <summary className="focus-visible:ring-ring/50 hover:bg-surface-2 cursor-pointer rounded-md px-2 py-1.5 outline-none focus-visible:ring-3">
          <Name className="inline font-medium break-words">
            {row.deliverable}
          </Name>{" "}
          {status ? (
            <Chip data-line-status="" tone={status.tone} className="ml-1">
              {status.text}
            </Chip>
          ) : null}
          <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <Bar
              percent={percent}
              tone={
                status?.tone === "attention"
                  ? "attention"
                  : status?.tone === "ok"
                    ? "ok"
                    : "accent"
              }
              className="h-2.5 min-w-0 flex-1 basis-40"
            />
            <span
              className="min-w-[9em] font-medium tabular-nums sm:text-right"
              data-delivered=""
            >
              {deliveredText(row)}
            </span>
          </span>
        </summary>
        <div className="flex flex-col gap-2 px-2 pt-2 pb-3">
          <p className="text-muted-foreground">
            {[row.service, row.department].filter(Boolean).join(" · ")}
          </p>
          <dl className="text-muted-foreground flex flex-wrap gap-x-6 gap-y-1">
            <Fact label="Counted from linked work">
              {row.delivered_qty === null
                ? "Not counted yet"
                : qty(row.delivered_qty)}
            </Fact>
            <Fact label="Correction">
              {row.correction_qty === null
                ? "None"
                : `${correctionText(row.correction_qty)}, by ${row.corrected_by_name ?? "someone who left"} on ${formatDate(row.corrected_at)}`}
            </Fact>
            {row.planned_qty && row.expected_qty !== null ? (
              <Fact label={isCurrent ? "Due by now" : "Due that month"}>
                about {qty(row.expected_qty)}
              </Fact>
            ) : null}
            {row.unit ? <Fact label="Unit">{row.unit}</Fact> : null}
          </dl>
          {row.correction_note ? (
            <p className="break-words whitespace-pre-wrap">
              Reason for the correction: {row.correction_note}
            </p>
          ) : null}
          {row.note ? (
            <p className="break-words whitespace-pre-wrap">
              Why it is behind: {row.note}
            </p>
          ) : null}
          {undated ? <p data-undated="">{undated}</p> : null}
          {period ? <p className="text-muted-foreground">{period}</p> : null}
          {row.was_paused ? (
            <p className="text-muted-foreground">
              The brand was paused for part of this month. Those days are not
              due.
            </p>
          ) : null}
          {row.can_correct ? (
            <Disclosure label="Correct the count">
              <CorrectionForm current={correctionValues(row)} name={name} />
            </Disclosure>
          ) : null}
        </div>
      </details>
      <span className="flex shrink-0 items-center gap-1 pt-1.5">
        <AlertBadge label={row.deliverable} count={load.alerts.get(row.id)} />
        {first ? (
          <ThreadBadge
            recordType="brand"
            recordId={brand.id}
            anchor={anchor}
            label={`${brand.name} · SOW line: ${row.deliverable.slice(0, 80)}`}
            startPageKey={`brand:${brand.slug}`}
            goTo={`/brands/${encodeURIComponent(brand.slug)}?line=${row.sow_item_id}`}
            follows="left"
          />
        ) : null}
      </span>
    </li>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-1.5">
      <dt>{label}:</dt>
      <dd className="text-foreground tabular-nums">{children}</dd>
    </div>
  );
}
