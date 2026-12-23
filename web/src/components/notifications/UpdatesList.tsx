"use client";

import { Dialog } from "@base-ui/react/dialog";
import { AlarmClock, BellOff, Check, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  istLocalToDate,
  lineExtra,
  type NotificationLine,
  reasonChip,
  snoozeOptions,
} from "./model";

/**
 * Updates (docs/03 §4): everything that is not a remark, grouped by
 * group_key. Enter or a click opens one in the window in the middle of the
 * screen; E marks it done, H snoozes it, U marks it unread (InboxLayout keys).
 */
export function UpdatesList({
  lines,
  cursorKey,
  onOpen,
  onDone,
  onSnooze,
}: {
  lines: readonly NotificationLine[];
  cursorKey: string | null;
  onOpen: (line: NotificationLine) => void;
  onDone: (line: NotificationLine) => void;
  onSnooze: (line: NotificationLine) => void;
}) {
  if (lines.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <BellOff aria-hidden="true" className="text-muted-foreground size-6" />
        <p className="text-sm font-semibold">No updates</p>
        <p className="text-muted-foreground text-xs">
          Approvals, new joiners, Google Sheet updates and alerts for you show
          here.
        </p>
      </div>
    );
  }
  return (
    <ul
      aria-label="Updates"
      className="min-h-0 flex-1 overflow-y-auto border-t"
    >
      {lines.map((line) => {
        const when = formatRelative(line.newest.created_at);
        return (
          <li key={line.key} className="flex items-start gap-1 border-b pr-2">
            <button
              type="button"
              data-update-row={line.key}
              data-cursor={cursorKey === line.key ? "" : undefined}
              onClick={() => onOpen(line)}
              className={cn(
                "hover:bg-accent flex min-w-0 flex-1 flex-col gap-1 px-3 py-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-inset",
                cursorKey === line.key && "bg-muted/60",
              )}
            >
              <span className="flex items-center gap-2 text-xs">
                <span className="bg-muted rounded px-1.5 py-0.5 font-medium">
                  {reasonChip(line.newest)}
                </span>
                <span className="sr-only">. </span>
                <span className="text-muted-foreground">{when}</span>
                <span className="sr-only">. </span>
                {line.unread ? (
                  <span
                    className="bg-primary size-2 rounded-full"
                    aria-hidden="true"
                  />
                ) : null}
              </span>
              <span
                className={cn(
                  "text-sm",
                  line.unread ? "font-semibold" : "font-medium",
                )}
              >
                {line.title}
                {line.count > 1 ? (
                  <span className="text-muted-foreground font-normal">
                    {" "}
                    ({line.count})
                  </span>
                ) : null}
                <span className="sr-only">{lineExtra(line)}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSnooze(line)}
              className="hover:bg-accent mt-2 flex size-8 items-center justify-center rounded-lg"
            >
              <AlarmClock aria-hidden="true" className="size-4" />
              <span className="sr-only">Snooze: {line.title}</span>
            </button>
            <button
              type="button"
              onClick={() => onDone(line)}
              className="hover:bg-accent mt-2 flex size-8 items-center justify-center rounded-lg"
            >
              <Check aria-hidden="true" className="size-4" />
              <span className="sr-only">Mark done: {line.title}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** H: 1 hour, tomorrow 9:00, next Monday 9:00 (IST), or a custom time. */
export function SnoozeDialog({
  line,
  onClose,
  onSnooze,
  finalFocus,
}: {
  line: NotificationLine | null;
  onClose: () => void;
  onSnooze: (line: NotificationLine, until: Date) => void;
  /** Where the focus goes when it closes; null for where it was (QA D5). */
  finalFocus?: () => HTMLElement | null;
}) {
  const [custom, setCustom] = useState("");
  const [error, setError] = useState<string | null>(null);
  const options = snoozeOptions();
  return (
    <Dialog.Root
      open={line !== null}
      onOpenChange={(next) => {
        if (!next) {
          setCustom("");
          setError(null);
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20" />
        <Dialog.Popup
          finalFocus={finalFocus}
          className="bg-card text-card-foreground fixed top-1/2 left-1/2 z-50 w-[360px] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border p-4 shadow-2xl outline-none"
        >
          <div className="mb-3 flex items-center gap-2">
            <Dialog.Title className="flex-1 text-sm font-semibold">
              Snooze until
            </Dialog.Title>
            <Dialog.Close className="hover:bg-accent flex size-8 items-center justify-center rounded-lg">
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">Close</span>
            </Dialog.Close>
          </div>
          {line ? (
            <div className="space-y-2">
              {options.map((o) => (
                <Button
                  key={o.id}
                  variant="outline"
                  className="w-full justify-between"
                  onClick={() => onSnooze(line, o.until)}
                >
                  <span>{o.label}</span>
                  <span className="text-muted-foreground text-xs">
                    {formatDateTime(o.until)}
                  </span>
                </Button>
              ))}
              <form
                className="space-y-1 pt-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const until = istLocalToDate(custom);
                  if (!until) {
                    setError("Pick a date and time in the future.");
                    return;
                  }
                  onSnooze(line, until);
                }}
              >
                <label htmlFor="snooze-custom" className="text-xs font-medium">
                  Custom (IST)
                </label>
                <div className="flex gap-2">
                  <input
                    id="snooze-custom"
                    type="datetime-local"
                    value={custom}
                    onChange={(e) => {
                      setCustom(e.target.value);
                      setError(null);
                    }}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "snooze-error" : undefined}
                    className="border-input bg-background h-9 min-w-0 flex-1 rounded-lg border px-2 text-sm"
                  />
                  <Button type="submit">Snooze</Button>
                </div>
                {error ? (
                  <p
                    id="snooze-error"
                    role="alert"
                    className="text-destructive text-xs"
                  >
                    {error}
                  </p>
                ) : null}
              </form>
            </div>
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
