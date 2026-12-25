import { enumLabel, type EnumValue } from "@/lib/enums";

/**
 * The History tab (docs/02 F7): every remark, decision, stage change, SOW
 * version, member change and alert on the brand, newest first. This module
 * turns the rows RLS returned into one list; brand-data.ts reads them.
 */

export const HISTORY_KINDS = [
  "remark",
  "decision",
  "stage",
  "sow",
  "member",
  "alert",
] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];

export const HISTORY_LABEL: Readonly<Record<HistoryKind, string>> = {
  remark: "Remark",
  decision: "Decision",
  stage: "Stage change",
  sow: "SOW version",
  member: "Member change",
  alert: "Alert",
};

export interface HistoryEvent {
  id: string;
  kind: HistoryKind;
  /** A timestamp, or a date (YYYY-MM-DD) when only the day is recorded. */
  at: string;
  text: string;
  detail?: string | null;
  who?: string | null;
  href?: string | null;
}

export interface Person {
  full_name: string;
  display_name: string | null;
}
export function nameOf(p: Person | null | undefined): string | null {
  return p ? p.display_name || p.full_name : null;
}
const HIDDEN = "Someone you cannot see";

export interface HistoryRows {
  threads: {
    id: string;
    type: EnumValue<"thread_type">;
    record_type: string;
    record_label: string;
    created_at: string;
    resolved_at: string | null;
    creator: Person | null;
    resolver: Person | null;
  }[];
  decisions: {
    id: string;
    title: string;
    status: EnumValue<"decision_status">;
    decision: string | null;
    created_at: string;
    decided_at: string | null;
    creator: Person | null;
    decider: Person | null;
  }[];
  stages: {
    id: string;
    from_stage: EnumValue<"opp_stage"> | null;
    to_stage: EnumValue<"opp_stage">;
    changed_at: string;
    note: string | null;
    changer: Person | null;
    opportunity: { code: string } | null;
  }[];
  sows: {
    id: string;
    version: number;
    status: EnumValue<"sow_status">;
    created_at: string;
    sent_on: string | null;
    signed_on: string | null;
    writer: Person | null;
  }[];
  members: {
    id: string;
    role_on_brand: EnumValue<"member_role">;
    from_date: string;
    to_date: string | null;
    person: Person | null;
  }[];
  alerts: {
    id: string;
    title: string;
    detail: string;
    severity: EnumValue<"severity">;
    first_seen_at: string;
    resolved_at: string | null;
    resolution_note: string | null;
    resolver: Person | null;
  }[];
}

/** A day without a time sorts as that day's midnight in India (G-09). */
function epoch(at: string): number {
  return new Date(at.length === 10 ? `${at}T00:00:00+05:30` : at).getTime();
}

export function buildHistory(
  rows: HistoryRows,
  brandSlug: string,
  today: string,
): HistoryEvent[] {
  const page = `/brands/${encodeURIComponent(brandSlug)}`;
  const events: HistoryEvent[] = [];

  for (const t of rows.threads) {
    const on = t.record_type === "brand" ? "" : ` on ${t.record_label}`;
    const href = `${page}?tab=history&thread=${t.id}`;
    events.push({
      id: `thread:${t.id}`,
      kind: "remark",
      at: t.created_at,
      text: `${enumLabel("thread_type", t.type)} started${on}`,
      who: nameOf(t.creator),
      href,
    });
    if (t.resolved_at)
      events.push({
        id: `thread-resolved:${t.id}`,
        kind: "remark",
        at: t.resolved_at,
        text: `${enumLabel("thread_type", t.type)} resolved${on}`,
        who: nameOf(t.resolver),
        href,
      });
  }

  for (const d of rows.decisions) {
    const href = `/decisions/${d.id}`;
    events.push({
      id: `decision:${d.id}`,
      kind: "decision",
      at: d.created_at,
      text: `Decision asked for: ${d.title}`,
      // Deferring and cancelling store no time of their own, so say it here.
      detail:
        d.status === "deferred" || d.status === "cancelled"
          ? `Now ${enumLabel("decision_status", d.status).toLowerCase()}`
          : null,
      who: nameOf(d.creator),
      href,
    });
    if (d.decided_at)
      events.push({
        id: `decision-made:${d.id}`,
        kind: "decision",
        at: d.decided_at,
        text: `Decided: ${d.title}`,
        detail: d.decision,
        who: nameOf(d.decider),
        href,
      });
  }

  for (const s of rows.stages) {
    const to = enumLabel("opp_stage", s.to_stage);
    events.push({
      id: `stage:${s.id}`,
      kind: "stage",
      at: s.changed_at,
      text: `${s.opportunity?.code ?? "Deal"}: ${
        s.from_stage
          ? `${enumLabel("opp_stage", s.from_stage)} to ${to}`
          : `entered ${to}`
      }`,
      detail: s.note,
      who: nameOf(s.changer),
    });
  }

  for (const s of rows.sows) {
    const name = `SOW version ${s.version}`;
    events.push({
      id: `sow:${s.id}`,
      kind: "sow",
      at: s.created_at,
      text: `${name} written`,
      detail: s.status === "superseded" ? "Now superseded" : null,
      who: nameOf(s.writer),
    });
    if (s.sent_on)
      events.push({
        id: `sow-sent:${s.id}`,
        kind: "sow",
        at: s.sent_on,
        text: `${name} sent to the client`,
      });
    if (s.signed_on)
      events.push({
        id: `sow-signed:${s.id}`,
        kind: "sow",
        at: s.signed_on,
        text: `${name} signed by the client`,
      });
  }

  for (const m of rows.members) {
    const who = nameOf(m.person) ?? HIDDEN;
    const role = enumLabel("member_role", m.role_on_brand).toLowerCase();
    // History is what happened: a start or an end still to come is not in it.
    if (m.from_date <= today)
      events.push({
        id: `member:${m.id}`,
        kind: "member",
        at: m.from_date,
        text: `${who} joined the brand as ${role}`,
      });
    if (m.to_date && m.to_date <= today)
      events.push({
        id: `member-end:${m.id}`,
        kind: "member",
        at: m.to_date,
        text: `${who} left the brand (${role})`,
      });
  }

  for (const a of rows.alerts) {
    const href = `${page}?tab=history&alert=${a.id}`;
    events.push({
      id: `alert:${a.id}`,
      kind: "alert",
      at: a.first_seen_at,
      text: a.title,
      detail: a.detail,
      href,
    });
    if (a.resolved_at)
      events.push({
        id: `alert-closed:${a.id}`,
        kind: "alert",
        at: a.resolved_at,
        text: `Closed: ${a.title}`,
        detail: a.resolution_note,
        who: nameOf(a.resolver),
        href,
      });
  }

  return events.sort(
    (a, b) => epoch(b.at) - epoch(a.at) || (a.id < b.id ? 1 : -1),
  );
}
