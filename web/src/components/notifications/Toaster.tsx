"use client";

import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NotificationRow } from "./model";
import { reasonChip } from "./model";

export interface ToastItem {
  row: NotificationRow;
  /** Epoch ms when it goes away. */
  until: number;
}

/**
 * Toasts (docs/03 §4): high and critical notifications that arrive while the
 * panel is open, for 6 seconds, with Open (the window in the middle of the
 * screen, not a new page) and Done. Announced politely; never more than three.
 */
export function Toaster({
  items,
  onOpen,
  onDone,
  onDismiss,
}: {
  items: readonly ToastItem[];
  onOpen: (item: ToastItem) => void;
  onDone: (item: ToastItem) => void;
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
          key={item.row.id}
          role="status"
          data-toast=""
          className="bg-card text-card-foreground pointer-events-auto flex items-start gap-3 rounded-xl border p-3 shadow-lg"
        >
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
              <Button size="sm" variant="outline" onClick={() => onDone(item)}>
                <Check aria-hidden="true" className="size-4" />
                Done
              </Button>
            </div>
          </div>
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
