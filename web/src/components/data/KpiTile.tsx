"use client";

import { useRef, useState } from "react";
import {
  barPercent,
  earlierRole,
  footText,
  howOften,
  type KpiRow,
  measuredText,
  NO_VALUE,
  type Scope,
  splitGroups,
  stateOf,
  tileState,
  verdictOf,
} from "@/app/(app)/kpis/_lib/model";
import { KpiRemarkButton } from "@/components/threads/KpiRemarkButton";
import { keyId } from "@/components/threads/model";
import type { Tone } from "@/lib/enums";
import { cn } from "@/lib/utils";
import { Bar } from "./Bar";
import { Chip } from "./Chip";
import { KpiWindow } from "./KpiWindow";

/** How many kinds of a KPI with several numbers fit on its tile; its window has them all. */
const SPLIT_LINES = 3;

/** A word about a KPI in a chip: the word says it, the colour only helps. */
export function KpiChip({ label, tone }: { label: string; tone: Tone }) {
  return <Chip tone={tone}>{label}</Chip>;
}

/**
 * One KPI on a scorecard (docs/09 §5), as in the prototype: its name and how
 * often it is looked at, the number, a bar for a percentage, and what the
 * number is made of. The tile opens a window with how it is measured (N19);
 * the speech bubble in the corner opens this KPI's chat. Missing is said in
 * words, never shown as 0 (G-10).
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
  const button = useRef<HTMLButtonElement>(null);
  const state = stateOf(row);
  const verdict = verdictOf(row);
  const split = splitGroups(row);
  const earlier = earlierRole(row);
  const foot = footText(row);
  const now = tileState(row);
  // The company has no remarks: a KPI remark hangs on a person, a department or a unit.
  const remarks = scope.id !== null && !row.hidden;
  return (
    <li
      className="group/badge relative min-w-0"
      data-remark-anchor={keyId({
        recordType: "kpi",
        recordId: scope.id,
        pageKey: null,
        anchor: `kpi:${row.code}`,
      })}
      data-kpi-tile={row.code}
    >
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="bg-card hover:border-line hover:bg-surface-2 flex h-full w-full flex-col gap-2 rounded-xl border p-4 text-left transition-colors"
      >
        <span
          className={cn(
            "flex w-full items-start justify-between gap-2",
            remarks && "pr-9",
          )}
        >
          <span className="text-soft min-h-10 min-w-0 text-[13px] leading-5 font-medium wrap-anywhere">
            {row.name}
          </span>
          <span className="bg-accent text-muted-foreground shrink-0 rounded-full border px-2 text-[11px] leading-[18px]">
            {howOften(row)}
          </span>
        </span>
        {state === "split" ? (
          <span className="flex min-h-11 flex-col justify-end gap-0.5 text-sm">
            {split.slice(0, SPLIT_LINES).map((group) => (
              <span key={group.key}>
                {group.label}: {group.parts[0].label.toLowerCase()}{" "}
                <span className="font-semibold tabular-nums">
                  {group.parts[0].value}
                </span>
              </span>
            ))}
            {split.length > SPLIT_LINES ? (
              <span className="text-muted-foreground text-xs">
                and {split.length - SPLIT_LINES} more
              </span>
            ) : null}
          </span>
        ) : (
          <span
            className={cn(
              "flex min-h-11 items-center",
              row.actual === null
                ? "text-muted-foreground text-base font-medium"
                : "text-[30px] leading-none font-semibold tracking-[-1px] tabular-nums",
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
        )}
        <Bar percent={barPercent(row)} className="h-1 w-full rounded-[2px]" />
        {earlier ? <span className="text-xs">{earlier}</span> : null}
        {/* On target needs no chip; tracking only and no target are in the window. */}
        {verdict?.tone === "attention" ? (
          <span>
            <KpiChip {...verdict} />
          </span>
        ) : null}
        <span className="text-muted-foreground mt-auto flex w-full items-end justify-between gap-3 text-xs">
          <span className="min-w-0 wrap-anywhere">{foot}</span>
          {now ? (
            <span
              className={cn(
                "shrink-0",
                now.tone === "live" && "text-link font-medium",
                now.tone === "attention" && "text-status-attention font-medium",
              )}
            >
              {now.tone === "live" ? (
                <span
                  aria-hidden="true"
                  className="bg-primary mr-1 inline-block size-1.5 rounded-full align-middle"
                />
              ) : null}
              {now.label}
            </span>
          ) : null}
        </span>
      </button>
      {remarks ? (
        <KpiRemarkButton
          ownerId={scope.id!}
          code={row.code}
          label={`${row.name} · ${ownerName}`}
          startPageKey={pageKey}
          className="absolute top-2.5 right-2.5"
        />
      ) : null}
      <KpiWindow
        row={row}
        scope={scope}
        ownerName={ownerName}
        finished={finished}
        open={open}
        opener={button}
        onClose={() => setOpen(false)}
      />
    </li>
  );
}
