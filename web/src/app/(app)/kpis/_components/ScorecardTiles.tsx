"use client";

import { ChartColumn } from "lucide-react";
import { useId, useState } from "react";
import { EmptyState } from "@/components/data/EmptyState";
import { KpiRemarkButton } from "@/components/threads/KpiRemarkButton";
import { keyId } from "@/components/threads/model";
import { humanizeEnumValue } from "@/lib/enums";
import { formatDate, formatRupees, MISSING_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Scorecard, ScorecardTile } from "./scorecard-data";

/**
 * KPI tiles for one scorecard (docs/09 §5 KPI tile, N19). Every tile has the
 * speech-bubble button in its corner, which opens that KPI's chat; clicking
 * the tile itself opens How it is measured. Missing values read "data
 * incomplete", never zero, and a value from incomplete data says so (G-10).
 */
export function ScorecardTiles({
  scorecard,
  pageKey,
  headingLevel = 2,
}: {
  scorecard: Scorecard;
  pageKey: string;
  headingLevel?: 2 | 3;
}) {
  if (scorecard.tiles.length === 0) {
    return (
      <EmptyState
        title="No KPIs on this scorecard yet"
        icon={ChartColumn}
        headingLevel={headingLevel}
      >
        KPIs show here once they are set for {scorecard.person.name}&apos;s
        role.
      </EmptyState>
    );
  }
  return (
    <ul
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      aria-label={`KPIs of ${scorecard.person.name}`}
    >
      {scorecard.tiles.map((tile) => (
        <Tile
          key={tile.code}
          tile={tile}
          person={scorecard.person}
          pageKey={pageKey}
        />
      ))}
    </ul>
  );
}

function Tile({
  tile,
  person,
  pageKey,
}: {
  tile: ScorecardTile;
  person: Scorecard["person"];
  pageKey: string;
}) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const anchor = keyId({
    recordType: "kpi",
    recordId: person.id,
    pageKey: null,
    anchor: `kpi:${tile.code}`,
  });
  return (
    <li
      className="bg-card relative rounded-xl border"
      data-remark-anchor={anchor}
      data-kpi-tile={tile.code}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full flex-col gap-1 rounded-xl p-4 pr-14 text-left hover:bg-[var(--s3)]"
      >
        <span className="text-muted-foreground text-xs">{tile.code}</span>
        <span className="text-sm font-semibold">{tile.name}</span>
        <span
          className={cn(
            "text-lg font-semibold tabular-nums",
            tile.actual === null && "text-muted-foreground text-sm font-normal",
          )}
        >
          {tile.actual === null
            ? emptyLabel(tile)
            : formatValue(tile.actual, tile.unit)}
        </span>
        {tile.actual !== null && !tile.complete ? (
          <span className="text-muted-foreground text-xs">
            {tile.failed ? FAILED_LABEL : MISSING_LABEL.incomplete}
          </span>
        ) : null}
        <span className="text-tertiary text-xs">
          {humanizeEnumValue(tile.cadence)}
          {tile.period ? ` · ${periodText(tile.period)}` : ""}
          {tile.target !== null
            ? ` · target ${formatValue(tile.target, tile.unit)}`
            : ""}
        </span>
      </button>
      <KpiRemarkButton
        ownerId={person.id}
        code={tile.code}
        label={`${tile.name} · ${person.name}`}
        startPageKey={pageKey}
        className="absolute top-3 right-3"
      />
      {open ? (
        <div id={panel} className="border-t px-4 py-3 text-sm">
          <p className="font-medium">How it is measured</p>
          <p className="text-muted-foreground mt-1">{tile.formula}</p>
        </div>
      ) : null}
    </li>
  );
}

const FAILED_LABEL = "could not be calculated";

/** Why there is no value: the run failed, an input is missing, or nothing was due (G-10). */
function emptyLabel(tile: ScorecardTile): string {
  if (tile.hidden) return "not shown to you";
  if (tile.failed) return FAILED_LABEL;
  return tile.complete ? "nothing due" : MISSING_LABEL.incomplete;
}

/** The days a value is for, so that an old one is not taken for this week's. */
function periodText({ start, end }: { start: string; end: string }): string {
  return start === end
    ? formatDate(start)
    : `${formatDate(start)} to ${formatDate(end)}`;
}

function formatValue(value: number, unit: string): string {
  // Money is stored in paise (G-08).
  if (unit === "inr") return formatRupees(Math.round(value));
  const n = value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  if (unit === "pct") return `${n}%`;
  if (unit === "days") return `${n} days`;
  if (unit === "hours") return `${n} h`;
  return n;
}
