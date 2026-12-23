"use client";

import { MessageSquare } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * TODO(P1-T10): replace this stub with the shared ThreadBadge from
 * `@/components/threads` once branch p1-t10 is merged. The props are the
 * same as P1-T10's ThreadBadgeProps, so the swap is an import change only.
 *
 * Until then the badge marks every record that can have remarks (G-15,
 * docs/09 §5) and is reachable by keyboard, but it cannot open the remark
 * window yet: it says so, and it never navigates.
 */
export interface ThreadBadgeProps {
  /** The record's type (spec threads.record_type), e.g. "task", "project". */
  recordType: string;
  /** The record's id; null for a page. */
  recordId: string | null;
  /** An element on the record; null for every remark on the record. */
  anchor?: string | null;
  /** For a page remark: the page key. */
  pageKey?: string | null;
  /** The name people see, e.g. "KG-1042 · Write the captions". */
  label: string;
  /** The page a new remark from here opens on, e.g. "tasks". */
  startPageKey: string;
  /** Where Go to leads; defaults from the record type. */
  goTo?: string;
  /** Where the record lives, for the window's second line. */
  place?: string;
  variant?: "row" | "kpi" | "page";
  className?: string;
  children?: ReactNode;
}

export function ThreadBadge({
  recordType,
  recordId,
  anchor = null,
  label,
  className,
}: ThreadBadgeProps) {
  return (
    <button
      type="button"
      aria-label={`Remarks on ${label}`}
      aria-disabled="true"
      title="Remarks on this record open here once the remark window is added"
      data-badge={`${recordType}:${recordId ?? ""}${anchor ? `:${anchor}` : ""}`}
      data-stub="P1-T10"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className={cn(
        "bg-card text-muted-foreground focus-visible:ring-ring/50 inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium outline-none focus-visible:ring-3",
        className,
      )}
    >
      <MessageSquare aria-hidden="true" className="size-3.5" />
    </button>
  );
}
