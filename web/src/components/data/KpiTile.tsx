"use client";

import Link from "next/link";
import { useId, useState } from "react";
import {
  CADENCE_WORD,
  earlierRole,
  isIncomplete,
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
import { KpiRemarkButton } from "@/components/threads/KpiRemarkButton";
import { keyId } from "@/components/threads/model";
import type { Tone } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONE: Readonly<Record<Tone, string>> = {
  ok: "text-status-ok border-status-ok/40",
  attention: "text-status-attention border-status-attention/40",
  critical: "text-status-critical border-status-critical/40",
  info: "text-status-info border-status-info/40",
  neutral: "text-muted-foreground border-border",
};

/** How many kinds of a KPI with several numbers fit on its tile; its page has them all. */
const SPLIT_LINES = 3;

/** A word in a chip, as StatusChip shows an enum: the word says it, the colour only helps. */
export function KpiChip({ label, tone }: { label: string; tone: Tone }) {
  return (
    <span
      className={cn(
        "bg-card inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs leading-none font-medium whitespace-nowrap",
        TONE[tone],
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

/**
 * One KPI on a scorecard (docs/09 §5): the value with its period, target,
 * weight and trend, and how sure it is. The speech bubble in the corner opens
 * this KPI's chat; clicking the tile opens "How it is measured" (N19), with
 * the way to its own page. Missing is said in words, never shown as 0 (G-10).
 */
export function KpiTile({
  row,
  scope,
  ownerName,
  pageKey,
  finished = false,
}: {
  row: KpiRow;
  scope: Scope;
  ownerName: string;
  pageKey: string;
  /** The scorecard shows the last finished period: so does the KPI's page behind the tile. */
  finished?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const state = stateOf(row);
  const verdict = verdictOf(row);
  const trend = trendText(row);
  const split = splitGroups(row);
  const until = openUntil(row);
  const earlier = earlierRole(row);
  const reason = reasonOf(row);
  const anchor = keyId({
    recordType: "kpi",
    recordId: scope.id,
    pageKey: null,
    anchor: `kpi:${row.code}`,
  });
  // The company has no remarks: a KPI remark hangs on a person, a department or a unit.
  const remarks = scope.id !== null && !row.hidden;
  return (
    <li
      className="bg-card relative rounded-xl border"
      data-remark-anchor={anchor}
      data-kpi-tile={row.code}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full flex-col gap-1 rounded-xl p-4 pr-14 text-left hover:bg-[var(--s3)]"
      >
        <span className="text-muted-foreground text-xs">{row.code}</span>
        <span className="text-sm font-semibold">{row.name}</span>
        {earlier ? <span className="text-xs">{earlier}</span> : null}
        <span className="flex w-full items-end justify-between gap-3">
          <span
            className={cn(
              "text-lg font-semibold tabular-nums",
              row.actual === null &&
                "text-muted-foreground text-sm font-normal",
            )}
          >
            {row.actual === null
              ? NO_VALUE[state]
              : measuredText(
                  row.actual,
                  row.unit,
                  row.numerator,
                  row.denominator,
                )}
          </span>
          <Sparkline past={row.past} />
        </span>
        {split.slice(0, SPLIT_LINES).map((group) => (
          <span key={group.key} className="text-xs">
            {group.label}: {group.parts[0].label.toLowerCase()}{" "}
            <span className="font-semibold tabular-nums">
              {group.parts[0].value}
            </span>
          </span>
        ))}
        {split.length > SPLIT_LINES ? (
          <span className="text-xs">
            and {split.length - SPLIT_LINES} more on its page
          </span>
        ) : null}
        {row.actual !== null && state === "failed" ? (
          <span className="text-xs">{NO_VALUE.failed}</span>
        ) : null}
        {isIncomplete(row) && (row.actual !== null || state === "split") ? (
          <span className="text-xs">{NO_VALUE.incomplete}</span>
        ) : null}
        {verdict ? (
          <span className="mt-0.5">
            <KpiChip {...verdict} />
          </span>
        ) : null}
        <span className="text-tertiary text-xs">
          {CADENCE_WORD[row.cadence]}
          {row.period_start && row.period_end
            ? ` · ${periodText(row.period_start, row.period_end)}`
            : ""}
          {row.running ? " · still running" : ""}
        </span>
        {until ? (
          <span className="text-xs">
            Can still change until {formatDate(until)}
          </span>
        ) : null}
        {row.hidden ? null : (
          <span className="text-tertiary text-xs">
            {state === "split" ? "Not compared with a target" : targetText(row)}
            {row.weight === null ? " · no weight" : ` · weight ${row.weight}`}
          </span>
        )}
        {trend ? <span className="text-tertiary text-xs">{trend}</span> : null}
      </button>
      {remarks ? (
        <KpiRemarkButton
          ownerId={scope.id!}
          code={row.code}
          label={`${row.name} · ${ownerName}`}
          startPageKey={pageKey}
          className="absolute top-3 right-3"
        />
      ) : null}
      {open ? (
        <div
          id={panel}
          className="flex flex-col gap-2 border-t px-4 py-3 text-sm"
        >
          <p className="font-medium">How it is measured</p>
          <p className="text-muted-foreground">{row.formula}</p>
          {reason ? <p>{reason}</p> : null}
          {row.computed_at ? (
            <p className="text-tertiary text-xs">
              Calculated {formatDateTime(row.computed_at)}
            </p>
          ) : null}
          {row.hidden ? null : (
            <p>
              <Link
                href={kpiHref(row.code, scope, { finished })}
                aria-label={`What ${row.name} was counted from, and how it changed`}
                className="text-link font-medium underline underline-offset-4"
              >
                What it was counted from, and how it changed
              </Link>
            </p>
          )}
        </div>
      ) : null}
    </li>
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
