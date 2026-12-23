"use client";

import { Check, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NotificationRow } from "./model";
import { reasonChip } from "./model";

export type ToastItem =
  | {
      kind: "notification";
      id: string;
      row: NotificationRow;
      /** Epoch ms when it goes away. */
      until: number;
    }
  | {
      kind: "error";
      id: string;
      message: string;
      retry?: () => void;
      until: number;
    };

/**
 * Toasts (docs/03 §4, docs/09 §3): high and critical notifications that
 * arrive while the panel is open, for 6 seconds, with Open (the window in the
 * middle of the screen, not a new page) and Done; and errors in plain words
 * with Retry (a read-state change that did not save). Notifications are
 * announced politely, errors at once (role=alert). Never more than three of
 * each. A toast that holds the focus does not time out.
 */
export function Toaster({
  items,
  onOpen,
  onDone,
  onDismiss,
}: {
  items: readonly ToastItem[];
  onOpen: (item: ToastItem & { kind: "notification" }) => void;
  onDone: (item: ToastItem & { kind: "notification" }) => void;
  onDismiss: (item: ToastItem) => void;
}) {
  return (
    <section
      aria-label="New notifications"
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-24 z-[60] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2 md:bottom-4"
    >
      {items.map((item) => (
        <div
          key={item.id}
          role={item.kind === "error" ? "alert" : "status"}
          data-toast={item.kind}
          data-toast-id={item.id}
          className="bg-card text-card-foreground pointer-events-auto flex items-start gap-3 rounded-xl border p-3 shadow-lg"
        >
          {item.kind === "error" ? (
            <div className="min-w-0 flex-1">
              <p className="text-status-critical text-sm font-semibold">
                {item.message}
              </p>
              {item.retry ? (
                <div className="mt-2 flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onDismiss(item);
                      item.retry?.();
                    }}
                  >
                    <RotateCcw aria-hidden="true" className="size-4" />
                    Retry
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="min-w-0 flex-1">
              <p className="text-muted-foreground text-xs font-medium">
                {item.row.priority === "critical" ? "Urgent · " : ""}
                {reasonChip(item.row)}
              </p>
              <p className="truncate text-sm font-semibold">{item.row.title}</p>
              {item.row.body ? (
                <p className="text-muted-foreground line-clamp-2 text-sm">
                  {item.row.body}
                </p>
              ) : null}
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={() => onOpen(item)}>
                  Open
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onDone(item)}
                >
                  <Check aria-hidden="true" className="size-4" />
                  Done
                </Button>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => onDismiss(item)}
            className="hover:bg-accent flex size-8 items-center justify-center rounded-lg"
          >
            <X aria-hidden="true" className="size-4" />
            <span className="sr-only">Dismiss</span>
          </button>
        </div>
      ))}
    </section>
  );
}
