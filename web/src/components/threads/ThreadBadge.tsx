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
        variant === "kpi" && "h-7 px-1.5",
        className,
      )}
    >
      <MessageSquare aria-hidden="true" className="size-3.5" />
      {!empty ? <span aria-hidden="true">{counts.open}</span> : null}
      {tone === "alert" ? <span aria-hidden="true">!</span> : null}
      {tone === "unread" ? (
        <span
          aria-hidden="true"
          className="bg-status-critical size-1.5 rounded-full"
        />
      ) : null}
    </button>
  );
}
