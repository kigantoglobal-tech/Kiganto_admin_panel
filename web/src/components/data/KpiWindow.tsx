"use client";

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import Link from "next/link";
import type { ReactNode, RefObject } from "react";
import {
  countedText,
  earlierRole,
  formatKpiValue,
  type KpiRow,
  kpiHref,
  linePath,
  measuredText,
  NO_VALUE,
  openUntil,
  type PastPeriod,
  periodText,
  reasonOf,
  type Scope,
  splitGroups,
  stateOf,
  targetText,
  trendText,
  verdictOf,
} from "@/app/(app)/kpis/_lib/model";
import { formatDate, formatDateTime } from "@/lib/format";
import { Chip } from "./Chip";
import { Figure, Figures } from "./Figures";

/** The window of a KPI tile: the number against its target, how it is measured and where it comes from. */
export function KpiWindow({
  row,
  scope,
  ownerName,
  finished,
  open,
  opener,
  onClose,
}: {
  row: KpiRow;
  scope: Scope;
  ownerName: string;
  finished: boolean;
  open: boolean;
  opener: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          finalFocus={opener}
          data-kpi-window={row.code}
          className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex max-h-[90vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[640px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          <div className="flex items-start gap-3 border-b px-5 py-3">
            <div className="flex min-w-0 flex-1 flex-col">
              <Dialog.Title className="text-lg font-semibold wrap-anywhere">
                {row.name}
              </Dialog.Title>
              <p className="text-muted-foreground text-[13px]">{ownerName}</p>
            </div>
            <Dialog.Close className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg">
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">Close</span>
            </Dialog.Close>
          </div>
          <div className="flex flex-col gap-5 overflow-y-auto p-5">
            <KpiDetail
              row={row}
              scope={scope}
              finished={finished}
              onLeave={onClose}
            />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function KpiDetail({
  row,
  scope,
  finished,
  onLeave,
}: {
  row: KpiRow;
  scope: Scope;
  finished: boolean;
  onLeave: () => void;
}) {
  const state = stateOf(row);
  const verdict = verdictOf(row);
  const reason = reasonOf(row);
  const split = splitGroups(row);
  const until = openUntil(row);
  const earlier = earlierRole(row);
  const trend = trendText(row);
  return (
    <>
      <Figures label={`${row.name} in numbers`}>
        {row.actual === null ? (
          <Figure words={NO_VALUE[state]} label="Actual" />
        ) : (
          <Figure
            value={measuredText(
              row.actual,
              row.unit,
              row.numerator,
              row.denominator,
            )}
            label="Actual"
          />
        )}
        {row.hidden ? null : row.target === null || state === "split" ? (
          <Figure
            words={state === "split" ? "Not compared" : "Not set"}
            label="Target"
          />
        ) : (
          <Figure
            value={formatKpiValue(row.target, row.unit)}
            label={row.direction === "down" ? "Target, at most" : "Target"}
          />
        )}
        <Figure words={row.cadence_text ?? "Not set"} label="Review" />
      </Figures>
      {verdict || earlier ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          {verdict ? <Chip tone={verdict.tone}>{verdict.label}</Chip> : null}
          {earlier}
        </p>
      ) : null}
      {split.length > 0 ? (
        <dl className="flex flex-col gap-2 text-sm">
          {split.map((group) => (
            <div key={group.key}>
              <dt className="font-medium">{group.label}</dt>
              <dd className="text-muted-foreground">
                {group.parts
                  .map((part) => `${part.label} ${part.value}`)
                  .join(" · ")}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <Part title="How it is measured">
        <p>{row.formula}</p>
        {row.counted ? (
          <p className="text-muted-foreground">
            What the number is: {countedText(row.counted)}
          </p>
        ) : null}
      </Part>
      {row.evidence ? (
        <Part title="Evidence source">
          <p>{row.evidence}</p>
        </Part>
      ) : null}
      <Part title="Where this number comes from">
        {reason ? <p>{reason}</p> : null}
        {row.computed_at && row.period_start && row.period_end ? (
          <p>
            Counted from the records in this panel on{" "}
            {formatDateTime(row.computed_at)}, for{" "}
            {periodText(row.period_start, row.period_end)}
            {row.running ? ", which is still running" : ""}.
          </p>
        ) : null}
        {until ? <p>Can still change until {formatDate(until)}.</p> : null}
        {row.hidden ? null : (
          <p className="text-muted-foreground">
            {state === "split" ? "Not compared with a target" : targetText(row)}
            {row.weight === null ? " · no weight" : ` · weight ${row.weight}`}
            {` · ${row.code}`}
          </p>
        )}
        {trend ? (
          <p className="text-muted-foreground flex items-center gap-3">
            {trend}
            <Sparkline past={row.past} />
          </p>
        ) : null}
        {row.hidden ? null : (
          <p>
            <Link
              href={kpiHref(row.code, scope, { finished })}
              onClick={onLeave}
              aria-label={`What ${row.name} was counted from, and how it changed`}
              className="text-link font-medium underline underline-offset-4"
            >
              What {row.name} was counted from, and how it changed
            </Link>
          </p>
        )}
      </Part>
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 text-sm">
      <h3 className="text-base font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** The last periods as a thin line. Decoration: the words beside it and the page's table say the same. */
function Sparkline({ past }: { past: readonly PastPeriod[] }) {
  const values = past.map((p) => p.value);
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return null;
  const [w, h] = [64, 20];
  const min = Math.min(...known);
  const span = Math.max(...known) - min || 1;
  const x = (i: number) => 2 + (i * (w - 4)) / (values.length - 1);
  const y = (v: number) => h - 2 - ((v - min) / span) * (h - 4);
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      aria-hidden="true"
      className="text-link shrink-0"
    >
      <path
        d={linePath(past, (p) => p.value, x, y)}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
