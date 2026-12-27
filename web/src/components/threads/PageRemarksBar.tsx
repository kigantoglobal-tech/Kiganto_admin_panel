"use client";

import { MessageSquare } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useBadge } from "./BadgeProvider";
import { canSeePage, loadDefaults } from "./data";
import {
  type BadgeCounts,
  badgeName,
  canRaiseTyped,
  type ConversationKey,
  keyId,
  PAGES,
} from "./model";
import { useThreads } from "./PopoverProvider";
import { chatMeta } from "./ThreadBadge";

/**
 * The page threads rail (docs/03 §2 Page remarks, docs/09 §3): "Remarks on
 * this page" opens the page's own conversation (record_type 'page'), shows
 * its count, and tells people who can start remarks who page remarks go to:
 * "Remarks here go to Bharat T. unless you pick someone else" (N21). The
 * owner comes from settings.page_owners through thread_defaults.
 */
export function PageRemarksBar({
  pageKey,
  className,
}: {
  pageKey: string;
  className?: string;
}) {
  const { viewer } = useThreads();
  const label = PAGES[pageKey]?.label ?? "This page";
  const key = useMemo<ConversationKey>(
    () => ({ recordType: "page", recordId: null, pageKey, anchor: null }),
    [pageKey],
  );
  // Registered even while hidden, so the page's badges stay one call (N14);
  // the database counts nothing on a page the person cannot see.
  const { counts } = useBadge(key);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const mayRaise = canRaiseTyped(viewer.role);

  // Only roles whose docs/04 §3 modules include the page see its remarks
  // (P1-T09 round 2); nav.ts may show a page more widely.
  useEffect(() => {
    let live = true;
    void canSeePage(pageKey).then((ok) => {
      if (live) setAllowed(ok);
    });
    return () => {
      live = false;
    };
  }, [pageKey]);

  useEffect(() => {
    if (!mayRaise || !allowed) return;
    let live = true;
    void loadDefaults(key, pageKey, "instruction").then((d) => {
      if (live && d?.canStart) setOwner(d.assigneeName);
    });
    return () => {
      live = false;
    };
  }, [key, pageKey, mayRaise, allowed]);

  if (!allowed) return null;
  return (
    <PageRail
      conversation={key}
      counts={counts}
      label={label}
      owner={mayRaise ? owner : null}
      className={className}
    />
  );
}

/** The rail itself, shown only when the page's remarks are visible to the person. */
function PageRail({
  conversation: key,
  counts,
  label,
  owner,
  className,
}: {
  conversation: ConversationKey;
  counts: BadgeCounts;
  label: string;
  owner: string | null;
  className?: string;
}) {
  const { openChat } = useThreads();
  const pageKey = key.pageKey ?? "";
  const button = useRef<HTMLButtonElement>(null);

  return (
    <div className={className} data-remark-anchor={keyId(key)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          ref={button}
          type="button"
          data-page-remarks={pageKey}
          onClick={() =>
            openChat(
              { key, meta: chatMeta(key, { label, startPageKey: pageKey }) },
              button.current,
            )
          }
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium hover:bg-[var(--s3)]"
        >
          <MessageSquare aria-hidden="true" className="size-4" />
          Remarks on this page
          {counts.open > 0 ? (
            <span
              className={
                counts.unread > 0 || counts.overdue
                  ? "text-status-critical font-semibold tabular-nums"
                  : "text-tertiary tabular-nums"
              }
            >
              {counts.open}
            </span>
          ) : null}
          {/* The accessible name starts with the visible text (WCAG 2.5.3). */}
          {counts.open > 0 ? (
            <span className="sr-only">{`, ${badgeName(counts, label)}`}</span>
          ) : null}
        </button>
        {owner ? (
          <p
            className="text-muted-foreground text-xs"
            data-testid="page-owner-line"
          >
            Remarks here go to {owner} unless you pick someone else.
          </p>
        ) : null}
      </div>
    </div>
  );
}
