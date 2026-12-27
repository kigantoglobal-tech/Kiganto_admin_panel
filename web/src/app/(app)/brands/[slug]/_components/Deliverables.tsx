import { PackageCheck } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue, Tone } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AlertBadge } from "../../../tasks/_shared/AlertBadge";
import { Disclosure } from "../../_components/BrandForms";
import { type DeliverablesLoad, loadDeliverables } from "./DeliverablesData";
import { CorrectionForm } from "./DeliverablesForms";
import {
  canTakeBack,
  correctionText,
  correctionValues,
  deliveredText,
  type DeliverableRow,
  endsScopes,
  lineStatus,
  monthName,
  noPlanText,
  periodText,
  qty,
  undatedText,
} from "./DeliverablesModel";
import { IssueFocus } from "./IssuesForms";
import { ScopeForm } from "./ScopeForms";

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
            tasks linked to a line are counted by themselves.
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
          <LoadedScopes load={load} canEnd={endsScopes(me.role)} />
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
      className="grid grid-cols-1 gap-3"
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

/** A client from before the panel: where its plan comes from, and for whoever loads one, ending it. */
function LoadedScopes({ load, canEnd }: { load: Loaded; canEnd: boolean }) {
  if (load.loaded.length === 0) return null;
  return (
    <ul className="flex flex-col gap-3" aria-label="Loaded from a file">
      {load.loaded.map((scope) => {
        const name = scope.contract ? `contract ${scope.contract}` : "this SOW";
        return (
          <li key={scope.id} className="flex flex-col gap-1 text-sm">
            <p className="max-w-2xl break-words">
              {`What ${name} covers was signed on ${formatDate(scope.signed_on)} and loaded from a file on ${formatDate(scope.imported_on)}. It counts from that day; earlier months are not shown.`}
              {scope.end_on
                ? ` Its last day is ${formatDate(scope.end_on)}.`
                : ""}
            </p>
            {canEnd ? (
              <Disclosure label="End it or take it back" about={name}>
                <ScopeForm
                  current={{
                    id: scope.id,
                    end_on: scope.end_on,
                    version: scope.version,
                  }}
                  name={name}
                  canTakeBack={canTakeBack(scope.imported_on, load.today)}
                />
              </Disclosure>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function monthSummary(rows: DeliverableRow[]): string {
  const short = rows.filter(
    (row) => lineStatus(row, false)?.tone === "attention",
  ).length;
  const lines = `${rows.length} ${rows.length === 1 ? "line" : "lines"}`;
  return short ? `${lines}, ${short} short` : lines;
}

const TONE: Partial<Record<Tone, string>> = {
  ok: "text-status-ok border-status-ok/40",
  attention: "text-status-attention border-status-attention/40",
};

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
        "group/badge bg-card flex min-w-0 flex-col gap-2 rounded-xl border p-4 text-sm",
        focused && "ring-ring ring-2",
      )}
    >
      <div className="flex flex-wrap items-start gap-2">
        <Name className="min-w-0 flex-1 basis-48 font-medium break-words">
          {row.deliverable}
        </Name>
        {status ? (
          <span
            data-line-status=""
            className={cn(
              "bg-card inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-xs leading-none font-medium",
              TONE[status.tone],
            )}
          >
            {status.text}
          </span>
        ) : null}
        <AlertBadge label={row.deliverable} count={load.alerts.get(row.id)} />
        {first ? (
          <ThreadBadge
            recordType="brand"
            recordId={brand.id}
            anchor={anchor}
            label={`${brand.name} · SOW line: ${row.deliverable.slice(0, 80)}`}
            startPageKey={`brand:${brand.slug}`}
            goTo={`/brands/${encodeURIComponent(brand.slug)}?line=${row.sow_item_id}`}
          />
        ) : null}
      </div>
      <p className="text-muted-foreground">
        {[row.service, row.department].filter(Boolean).join(" · ")}
      </p>
      <p className="text-base font-semibold tabular-nums" data-delivered="">
        {deliveredText(row)}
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
          The brand was paused for part of this month. Those days are not due.
        </p>
      ) : null}
      {row.can_correct ? (
        <Disclosure label="Correct the count">
          <CorrectionForm current={correctionValues(row)} name={name} />
        </Disclosure>
      ) : null}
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
