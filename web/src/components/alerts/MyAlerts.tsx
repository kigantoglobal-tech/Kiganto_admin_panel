"use client";

import { BellOff } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ErrorState } from "@/components/data/ErrorState";
import { StatusChip } from "@/components/data/StatusChip";
import { formatRelative, ruleText } from "@/lib/format";
import { useAlertsOptional } from "./AlertsProvider";
import { loadMyAlertRows, type MyAlertRow } from "./data";

export interface MyAlertsState {
  rows: readonly MyAlertRow[] | null;
  failed: boolean;
  /** How many still wait for someone to take them; 0 until they are known. */
  open: number;
  reload: () => void;
}

/** The Inbox's Alerts tab reads again with the notifications and after every action on an alert. */
export function useMyAlerts(news: number): MyAlertsState {
  const acted = useAlertsOptional()?.version ?? 0;
  const [rows, setRows] = useState<MyAlertRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    loadMyAlertRows().then(
      (next) => {
        if (!live) return;
        setRows(next);
        setFailed(false);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [news, acted, again]);
  const reload = useCallback(() => setAgain((n) => n + 1), []);
  return {
    rows,
    failed,
    open: rows?.filter((r) => r.state === "open").length ?? 0,
    reload,
  };
}

const WHY: Readonly<Record<MyAlertRow["why"], string | null>> = {
  owner: null,
  escalated: "Escalated to you",
  cover: "You cover",
};

/** docs/03 §5 "Inbox, Alerts tab": everything I own or that was escalated to me, highest first, then oldest. */
export function MyAlerts({ alerts }: { alerts: MyAlertsState }) {
  const openAlert = useAlertsOptional()?.openAlert;
  if (alerts.failed && !alerts.rows)
    return (
      <div className="p-3">
        <ErrorState
          title="Your alerts could not be loaded"
          description="Nothing was changed. Try again in a moment."
          retry={alerts.reload}
        />
      </div>
    );
  if (!alerts.rows)
    return (
      <p role="status" className="text-muted-foreground p-4 text-sm">
        Loading your alerts…
      </p>
    );
  if (alerts.rows.length === 0)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <BellOff aria-hidden="true" className="text-muted-foreground size-6" />
        <p className="text-sm font-semibold">No open alerts</p>
        <p className="text-muted-foreground text-xs">
          When a rule finds something that needs you, or an alert is escalated
          to you, it shows here.
        </p>
      </div>
    );
  return (
    <ul aria-label="My alerts" className="min-h-0 flex-1 overflow-y-auto">
      {alerts.rows.map((row) => (
        <li key={row.id} className="border-b">
          <button
            type="button"
            data-my-alert={row.id}
            onClick={(event) =>
              openAlert?.(row.id, { opener: event.currentTarget })
            }
            className="hover:bg-accent flex w-full min-w-0 flex-col gap-1 px-3 py-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-inset"
          >
            <span className="flex flex-wrap items-center gap-2 text-xs">
              <StatusChip enumName="severity" value={row.severity} />
              {row.state !== "open" ? (
                <StatusChip enumName="alert_state" value={row.state} />
              ) : null}
              <span className="text-muted-foreground">
                {formatRelative(row.first_seen_at)}
              </span>
            </span>
            <span className="text-sm font-medium break-words">
              {ruleText(row.title)}
            </span>
            {WHY[row.why] ? (
              <span className="text-muted-foreground text-xs">
                {WHY[row.why]}
                {row.why === "cover" ? ` ${row.owner_name}` : ""}
                {row.why === "escalated" ? `, with ${row.owner_name}` : ""}
              </span>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}
