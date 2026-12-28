"use client";

import { MessageSquare } from "lucide-react";
import { type ReactNode, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";
import { useBadge } from "./BadgeProvider";
import {
  badgeName,
  badgeTone,
  type ConversationKey,
  goToHref,
  goToLabel,
  keyId,
  placeOf,
} from "./model";
import { type ChatMeta, useThreads } from "./PopoverProvider";

export interface ThreadBadgeProps {
  /** The record's type (spec threads.record_type), e.g. "brand", "task", "kpi", "page". */
  recordType: string;
  /** The record's id; for a KPI the scorecard owner; null for a page. */
  recordId: string | null;
  /** An element on the record (kpi:<code>, row:<id>); null for every remark on the record. */
  anchor?: string | null;
  /** For a page remark: the page key (threads.pages()). */
  pageKey?: string | null;
  /** The name people see, e.g. "Demo Foods". */
  label: string;
  /** The page a new remark from here opens on (threads.page_key), e.g. "brands" or "brand:demo-foods". */
  startPageKey: string;
  /** Where Go to leads; defaults from the record type. */
  goTo?: string;
  /** Where the record lives, for the window's second line. */
  place?: string;
  /** "kpi" for the corner button of a KPI tile. */
  variant?: "row" | "kpi" | "page";
  /**
   * It stands behind words: while it is empty it takes no room, and on hover
   * it lies over what is to its right ("left": in front of the alert badge at
   * a right edge, over what is to its left). Something around it needs
   * group/badge. Without this an empty one keeps its place, as in a column of
   * its own.
   */
  follows?: boolean | "left";
  className?: string;
  children?: ReactNode;
}

export function chatMeta(
  key: ConversationKey,
  props: Pick<ThreadBadgeProps, "label" | "startPageKey" | "goTo" | "place">,
): ChatMeta {
  return {
    label: props.label,
    place: props.place ?? placeOf(key, props.label),
    goToHref: props.goTo ?? goToHref(key, props.label),
    goToLabel: goToLabel(key.recordType),
    pageKey: props.startPageKey,
  };
}

/** The corner button of a KPI tile: a 32 px square, its number on the corner (docs/09 §5). */
const KPI =
  "relative size-8 justify-center rounded-lg px-0 hover:border-line hover:text-link pointer-coarse:size-10";
const KPI_COUNT =
  "absolute -top-2 -right-2 min-w-4.5 rounded-full px-1 text-center text-[11px] leading-4.5 font-semibold";

/**
 * The remark badge on a record (docs/03 §2, docs/09 §5): the count of open
 * remarks, red when something is unread for the person, "!" when one is
 * overdue or an escalation. With none it shows on hover or keyboard focus
 * (and always on touch screens). Clicking it opens the record's chat in the
 * middle of the screen and never navigates (N1). Counts come from the page's
 * one BadgeProvider call (N14).
 */
export function ThreadBadge({
  recordType,
  recordId,
  anchor = null,
  pageKey = null,
  label,
  startPageKey,
  goTo,
  place,
  variant = "row",
  follows = false,
  className,
}: ThreadBadgeProps) {
  const key = useMemo<ConversationKey>(
    () => ({
      recordType,
      recordId: recordType === "page" ? null : recordId,
      pageKey: recordType === "page" ? pageKey : null,
      anchor,
    }),
    [recordType, recordId, pageKey, anchor],
  );
  const { counts, loaded } = useBadge(key);
  const { openChat } = useThreads();
  const button = useRef<HTMLButtonElement>(null);
  const tone = badgeTone(counts);
  const name = badgeName(counts, label);
  const empty = tone === "hidden";

  return (
    <button
      ref={button}
      type="button"
      aria-label={name}
      data-badge={keyId(key)}
      data-tone={tone}
      data-open-count={loaded ? counts.open : undefined}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        openChat(
          { key, meta: chatMeta(key, { label, startPageKey, goTo, place }) },
          button.current,
        );
      }}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium tabular-nums transition-opacity",
        tone === "plain" && "bg-card text-muted-foreground",
        tone === "unread" &&
          "border-status-critical/40 text-status-critical bg-card",
        tone === "alert" &&
          "border-status-critical text-status-critical bg-card font-semibold",
        empty &&
          "text-muted-foreground bg-card opacity-0 group-focus-within/badge:opacity-100 group-hover/badge:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100",
        // Behind the alert badge and what else is in the row: no hole before them.
        empty && follows !== "left" && variant !== "kpi" && "order-last",
        empty &&
          follows &&
          "relative z-10 w-8 justify-center px-0 [@media(hover:hover)]:-my-3.5",
        empty && follows === true && "[@media(hover:hover)]:-mr-8",
        empty &&
          follows === "left" &&
          "order-first [@media(hover:hover)]:-ml-8",
        variant === "kpi" && KPI,
        variant === "kpi" &&
          !empty &&
          "text-link bg-selected border-[color-mix(in_srgb,var(--acc)_45%,var(--hl2))]",
        className,
      )}
    >
      <MessageSquare aria-hidden="true" className="size-3.5" />
      {!empty ? (
        <span
          aria-hidden="true"
          className={cn(
            variant === "kpi" && KPI_COUNT,
            variant === "kpi" &&
              (tone === "plain"
                ? "bg-primary text-primary-foreground"
                : "bg-destructive text-sidebar"),
          )}
        >
          {counts.open}
          {variant === "kpi" && tone === "alert" ? "!" : null}
        </span>
      ) : null}
      {variant !== "kpi" && tone === "alert" ? (
        <span aria-hidden="true">!</span>
      ) : null}
      {variant !== "kpi" && tone === "unread" ? (
        <span
          aria-hidden="true"
          className="bg-status-critical size-1.5 rounded-full"
        />
      ) : null}
    </button>
  );
}
