import { History } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import type { Me } from "@/lib/auth/me";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  type BrandHistory as Loaded,
  HISTORY_LIMIT,
  loadHistory,
} from "../_lib/brand-data";
import { BringBackForm } from "./BrandEditForms";
import { HISTORY_LABEL, type HistoryRows } from "../_lib/history";
import { Panel } from "./BrandParts";

const SOURCE: Readonly<Record<keyof HistoryRows, string>> = {
  threads: "remarks",
  decisions: "decisions",
  stages: "stage changes",
  sows: "SOW versions",
  members: "member changes",
  alerts: "alerts",
  changes: "health, status, Account Manager, contact and link changes",
};

/** The handover record (docs/02 F7): everything on the brand this person can open, newest first. */
export async function BrandHistory({
  me,
  brand,
  mayEdit,
}: {
  me: Me;
  brand: { id: string; slug: string };
  mayEdit: boolean;
}) {
  return (
    <HistoryList history={await loadHistory(me, brand)} mayEdit={mayEdit} />
  );
}

export function HistoryList({
  history,
  mayEdit = false,
}: {
  history: Loaded;
  /** Whether to offer to bring an archived contact or link back. */
  mayEdit?: boolean;
}) {
  const { events, failed, cut } = history;
  return (
    <Panel id="brand-history" title="History" announces={mayEdit}>
      <p className="text-muted-foreground text-sm">
        Remarks, decisions, stage changes, SOW versions, alerts, and changes of
        health, status, Account Manager, members, contacts and links, newest
        first. You see the ones you can open.
      </p>
      {failed.length > 0 ? (
        <p role="alert" className="text-status-critical text-sm">
          Data incomplete: {failed.map((k) => SOURCE[k]).join(", ")} could not
          be loaded. Try again in a moment.
        </p>
      ) : null}
      {events.length === 0 ? (
        failed.length === 0 ? (
          <EmptyState title="No history yet" headingLevel={3} icon={History}>
            The first remark, decision or change on this brand shows here.
          </EmptyState>
        ) : null
      ) : (
        <ol
          className="bg-card divide-y rounded-xl border"
          aria-label="History, newest first"
        >
          {events.map((event) => (
            <li
              key={event.id}
              data-history={event.kind}
              className="flex flex-col gap-0.5 px-4 py-2 text-sm"
            >
              <p className="text-muted-foreground text-xs">
                {HISTORY_LABEL[event.kind]} ·{" "}
                {event.at.length === 10
                  ? formatDate(event.at)
                  : formatDateTime(event.at)}
                {event.who ? ` · ${event.who}` : ""}
              </p>
              {event.href ? (
                <Link
                  href={event.href}
                  className="w-fit font-medium underline-offset-4 hover:underline"
                >
                  {event.text}
                </Link>
              ) : (
                <p className="font-medium wrap-anywhere">{event.text}</p>
              )}
              {event.detail ? (
                // A link's address is one long word.
                <p className="text-muted-foreground wrap-anywhere whitespace-pre-wrap">
                  {event.detail}
                </p>
              ) : null}
              {mayEdit && event.archived ? (
                <BringBackForm {...event.archived} />
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {cut ? (
        <p className="text-muted-foreground text-sm">
          Only the latest {HISTORY_LIMIT} records of each kind are read, so
          older ones may be missing here.
        </p>
      ) : null}
    </Panel>
  );
}
