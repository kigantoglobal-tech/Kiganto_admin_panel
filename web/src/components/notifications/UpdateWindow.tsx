"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import Link from "next/link";
import { type RefObject, useEffect, useRef } from "react";
import { JoinerApprovalCard } from "@/app/(app)/people/_components/JoinerApprovalCard";
import { SetupRequestCard } from "@/app/(app)/people/_components/SetupRequestCard";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { type NotificationRow, notificationHref, reasonChip } from "./model";
import { useNotificationsOptional } from "./NotificationsProvider";

/**
 * The body of an update (a notification that is not a remark): what it says,
 * when, and Go to, which opens the exact page. Opening it marks it read.
 * Shown inside the bell's window, or in a window of its own (UpdateWindow).
 */
export function UpdateView({
  row,
  onBack,
  onClose,
  onDone,
  TitleAs = "h2",
}: {
  row: NotificationRow;
  onBack?: () => void;
  onClose: () => void;
  onDone: () => void;
  TitleAs?: React.ElementType;
}) {
  const patch = useNotificationsOptional()?.patch;
  // Opening marks it read. A failed write puts the row back and says so (the provider's error toast).
  const marked = useRef<string | null>(null);
  useEffect(() => {
    if (!patch || (row.read_at && row.seen_at)) return;
    if (marked.current === row.id) return;
    marked.current = row.id;
    const now = new Date().toISOString();
    void patch([row.id], {
      read_at: row.read_at ?? now,
      seen_at: row.seen_at ?? now,
    });
  }, [patch, row.id, row.read_at, row.seen_at]);

  const href = notificationHref(row);
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="hover:bg-accent flex size-9 items-center justify-center rounded-lg"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            <span className="sr-only">Back to notifications</span>
          </button>
        ) : null}
        <TitleAs className="flex-1 truncate text-sm font-semibold">
          {row.title}
        </TitleAs>
        <button
          type="button"
          onClick={onClose}
          className="hover:bg-accent flex size-9 items-center justify-center rounded-lg"
        >
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">Close</span>
        </button>
      </div>
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
        <p className="text-muted-foreground text-xs">
          <span className="bg-muted text-foreground mr-2 rounded px-1.5 py-0.5 font-medium">
            {reasonChip(row)}
          </span>
          {formatDateTime(row.created_at)}
        </p>
        {row.body ? (
          <p className="text-sm whitespace-pre-line">{row.body}</p>
        ) : (
          <p className="text-muted-foreground text-sm">
            No more detail in this update.
          </p>
        )}
        {row.record_type === "setup_request" && row.record_id ? (
          // P1-T21: a setup request is approved or declined right here (docs/09 §8).
          <SetupRequestCard requestId={row.record_id} />
        ) : null}
        {row.record_type === "joiner_setup" && row.record_id ? (
          // P1-T21 round 2: a joiner sheet sent for approval is read and decided right here.
          <JoinerApprovalCard setupId={row.record_id} />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2 border-t p-3">
        <Link href={href} onClick={onClose} className={buttonVariants()}>
          Go to
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
        {row.done_at ? null : (
          <Button variant="outline" onClick={onDone}>
            <Check aria-hidden="true" className="size-4" />
            Mark done
          </Button>
        )}
      </div>
    </div>
  );
}

/** An update opened from a toast or the Inbox: the window in the middle of the screen (docs/03 §4). */
export function UpdateWindow({
  row,
  opener,
  onClose,
  onDone,
}: {
  row: NotificationRow | null;
  opener: RefObject<HTMLElement | null>;
  onClose: () => void;
  onDone: (row: NotificationRow) => void;
}) {
  return (
    <Dialog.Root
      open={row !== null}
      modal="trap-focus"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          finalFocus={opener}
          data-update-window=""
          className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex max-h-[90vh] min-h-[320px] flex-col overflow-hidden rounded-t-2xl border shadow-2xl outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[540px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          {row ? (
            <UpdateView
              row={row}
              onClose={onClose}
              onDone={() => {
                onDone(row);
                onClose();
              }}
              TitleAs={Dialog.Title}
            />
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
