"use client";

import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useCallback, useState } from "react";
import { cn } from "@/lib/utils";
import { Conversation, RecordIcon } from "./Conversation";
import { DOCK_LIMIT, keyId } from "./model";
import { type DockItem, useThreads } from "./PopoverProvider";

/**
 * Pinned and Go-to-minimised chats at the bottom right (docs/03 §2 Pin,
 * docs/09 §5, N15). The dock lives in the app layout, so its chats stay open
 * and live while the person moves between pages. Up to 3 fit; a 4th asks the
 * person to close one first. A folded chat is a one-line title with a red
 * count when new messages arrive.
 */
export function MiniWindowDock() {
  const { dock, dockFull, dismissDockFull, unpin } = useThreads();
  if (dock.length === 0 && !dockFull) return null;
  return (
    <section
      aria-label="Pinned remarks"
      className="pointer-events-none fixed right-2 bottom-20 z-40 flex max-w-[calc(100vw-1rem)] flex-col items-end gap-2 md:right-4 md:bottom-4"
    >
      {dockFull ? (
        <div
          role="alert"
          className="bg-card pointer-events-auto w-80 rounded-xl border p-3 text-sm shadow-lg"
        >
          <p className="font-medium">
            The dock holds {DOCK_LIMIT} chats. Close one to pin another.
          </p>
          <ul className="mt-2 space-y-1">
            {dock.map((d) => (
              <li key={keyId(d.key)} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs">
                  {d.meta.label}
                </span>
                <button
                  type="button"
                  onClick={() => unpin(d.key)}
                  className="h-7 rounded-md border px-2 text-xs font-medium hover:bg-[var(--s3)]"
                >
                  Close<span className="sr-only"> {d.meta.label}</span>
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={dismissDockFull}
            className="text-muted-foreground mt-2 text-xs underline underline-offset-4"
          >
            Keep the dock as it is
          </button>
        </div>
      ) : null}
      <div className="flex flex-col-reverse items-end gap-2 md:flex-row md:items-end">
        {dock.map((item) => (
          <DockWindow key={keyId(item.key)} item={item} />
        ))}
      </div>
    </section>
  );
}

function DockWindow({ item }: { item: DockItem }) {
  const { unpin, setFolded, goTo } = useThreads();
  const [fresh, setFresh] = useState(0);
  const onNew = useCallback(
    (n: number) => {
      if (item.folded) setFresh((f) => f + n);
    },
    [item.folded],
  );
  const headingId = `dock-${keyId(item.key).replace(/[^a-zA-Z0-9]/g, "-")}`;
  return (
    <div
      className={cn(
        "bg-card pointer-events-auto flex w-80 flex-col overflow-hidden rounded-xl border shadow-xl",
        item.folded ? "h-11" : "h-[420px] max-h-[60vh]",
      )}
      data-dock-item={item.meta.label}
      data-folded={item.folded ? "true" : "false"}
      role="region"
      aria-labelledby={headingId}
    >
      <div className="flex h-11 shrink-0 items-center gap-1.5 border-b px-2">
        <RecordIcon
          recordType={item.key.recordType}
          className="text-link size-4 shrink-0"
        />
        <h2
          id={headingId}
          className="min-w-0 flex-1 truncate text-sm font-semibold"
        >
          {item.meta.label}
        </h2>
        {fresh > 0 ? (
          <span
            className="border-status-critical text-status-critical bg-card rounded-full border px-1.5 text-[11px] font-semibold tabular-nums"
            data-testid="dock-new"
          >
            {fresh}
            <span className="sr-only"> new</span>
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => goTo(item)}
          className="h-7 shrink-0 rounded-md border px-2 text-[11px] font-medium hover:bg-[var(--s3)]"
        >
          {item.meta.goToLabel}
        </button>
        <button
          type="button"
          onClick={() => {
            setFolded(item.key, !item.folded);
            setFresh(0);
          }}
          aria-expanded={!item.folded}
          className="hover:bg-accent flex size-7 items-center justify-center rounded-md"
        >
          {item.folded ? (
            <ChevronUp aria-hidden="true" className="size-4" />
          ) : (
            <ChevronDown aria-hidden="true" className="size-4" />
          )}
          <span className="sr-only">
            {item.folded
              ? `Open ${item.meta.label}`
              : `Fold ${item.meta.label}`}
          </span>
        </button>
        <button
          type="button"
          onClick={() => unpin(item.key)}
          className="hover:bg-accent flex size-7 items-center justify-center rounded-md"
        >
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">Close {item.meta.label}</span>
        </button>
      </div>
      {/* Folded chats stay mounted, so they stay live and can count new messages. */}
      <div className={cn("min-h-0 flex-1", item.folded && "hidden")}>
        <Conversation
          chat={item}
          variant="dock"
          onNewMessage={onNew}
          passive={item.folded}
        />
      </div>
    </div>
  );
}
