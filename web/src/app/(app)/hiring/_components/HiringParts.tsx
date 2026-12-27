import Link from "next/link";
import type { ReactNode } from "react";
import { dayText } from "@/app/(app)/decisions/_lib/registers";
import { NoAccess } from "@/components/data/NoAccess";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  type CandidateRow,
  type CapacityGap,
  type HistoryRow,
  inProcess,
  type Interview,
  interviewWord,
  RECOMMENDATION_LABEL,
  type Requisition,
  type RequisitionEvent,
  type Stage,
  stageAge,
  STEPS,
} from "../_lib/model";

const TH = "px-3 py-2 font-medium";
const TD = "px-3 py-1.5 align-top";
const LINK = "font-medium break-words underline-offset-4 hover:underline";
/** A link inside a sentence is always underlined. */
export const TEXT_LINK = "text-link underline underline-offset-4";

/** docs/04 §3 Hiring: what everyone else sees. */
export function NoHiring() {
  return (
    <NoAccess
      title="Hiring is not shared with you"
      actions={
        <Link href="/" className={`${TEXT_LINK} text-sm font-medium`}>
          Back to home
        </Link>
      }
    >
      Candidates and requisitions are for Talent, HR, the department&apos;s Team
      Lead, the Founder and the Business Head.
    </NoAccess>
  );
}

/** One answer for "does not exist" and "is not yours to see" (docs/04 §6). */
export function NotHere({ what }: { what: "requisition" | "candidate" }) {
  return (
    <NoAccess
      title={`This ${what} is not available`}
      actions={
        <Link href="/hiring" className={`${TEXT_LINK} text-sm font-medium`}>
          Back to hiring
        </Link>
      }
    >
      It does not exist, or it is not shared with you.
    </NoAccess>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="text-muted-foreground text-sm">
      {children}
    </p>
  );
}

export function Facts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {facts.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words whitespace-pre-line">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// ------------------------------------------------------------- requisitions

/** Open capacity alerts, by department, with the way to a pre-filled requisition (docs/02 F21 step 1). */
export function CapacityGaps({ gaps }: { gaps: CapacityGap[] }) {
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {gaps.map((g) => (
        <li key={g.department_id} data-capacity={g.department_id}>
          {g.department_name}:{" "}
          {g.people === 1 ? "1 person" : `${g.people} people`} over capacity
          since {formatDate(g.since)}.{" "}
          {g.waiting > 0
            ? `${g.waiting === 1 ? "1 requisition is" : `${g.waiting} requisitions are`} already running. `
            : ""}
          <Link
            href={`/hiring/new?capacity=${g.department_id}`}
            className={TEXT_LINK}
          >
            Raise a requisition for {g.department_name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function RequisitionTable({ rows }: { rows: Requisition[] }) {
  return (
    // relative: the screen-reader text inside must not widen the page.
    <ScrollRegion label="Requisitions" className="rounded-xl border">
      <table className="w-full text-[13px]" aria-label="Requisitions">
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            {[
              "Role",
              "Department",
              "Status",
              "Urgency",
              "In process",
              "Raised",
            ].map((h) => (
              <th key={h} scope="col" className={TH}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              data-requisition={r.id}
              data-status={r.status}
              className="border-t"
            >
              <td className={`${TD} max-w-72`}>
                <Link href={`/hiring/${r.id}`} className={LINK}>
                  {r.role_title}
                </Link>
              </td>
              <td className={TD}>{r.department?.name ?? "Not recorded"}</td>
              <td className={TD}>
                <StatusChip enumName="requisition_status" value={r.status} />
              </td>
              <td className={TD}>{enumLabel("priority", r.urgency)}</td>
              <td className={`${TD} tabular-nums`}>{inProcess(r.stages)}</td>
              <td className={TD}>
                {formatDate(r.created_at)}
                <span className="text-muted-foreground block text-xs">
                  {r.requester?.name ?? "By someone not recorded"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

const EVENT: Readonly<Record<RequisitionEvent["kind"], string>> = {
  raised: "Raised",
  changed: "Changed what is asked for",
  adjusted: "Changed the skills or the urgency",
  moved: "Moved",
};

/** Who raised it, who changed what, and who approved it (docs/02 F21). */
export function RequisitionHistory({ rows }: { rows: RequisitionEvent[] }) {
  if (rows.length === 0) return <Note>Nothing is recorded yet.</Note>;
  return (
    <ol className="divide-y">
      {rows.map((e) => (
        <li
          key={e.id}
          data-event={e.kind}
          className="flex flex-col gap-0.5 py-2 text-sm"
        >
          <span>
            {e.kind === "moved" && e.to_status
              ? enumLabel("requisition_status", e.to_status)
              : EVENT[e.kind]}
          </span>
          <span className="text-muted-foreground text-xs">
            {formatDateTime(e.at)} · {e.person?.name ?? "Not recorded"}
          </span>
          {e.details ? (
            <span className="break-words whitespace-pre-line">{e.details}</span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

// --------------------------------------------------------------- candidates

function CandidateCard({ row, now }: { row: CandidateRow; now: Date }) {
  return (
    <li
      data-candidate={row.id}
      className="bg-card flex min-w-0 flex-col gap-1 rounded-lg border p-2 text-[13px]"
    >
      <Link href={`/hiring/candidates/${row.id}`} className={LINK}>
        {row.name}
      </Link>
      <span className="text-muted-foreground text-xs break-words">
        {row.requisition?.role_title ?? "Requisition not available"}
      </span>
      <span className="text-muted-foreground text-xs">
        {row.owner?.name ?? "No recruiter"} · {stageAge(row.stage_at, now)}
      </span>
    </li>
  );
}

/** One column per stage a candidate moves through (docs/02 F21). */
export function CandidateBoard({
  rows,
  now,
}: {
  rows: CandidateRow[];
  now: Date;
}) {
  return (
    <ScrollRegion label="Candidate board" className="flex gap-3 pb-2">
      {STEPS.map((stage: Stage) => {
        const cards = rows.filter((r) => r.stage === stage);
        const label = enumLabel("candidate_stage", stage);
        return (
          <section
            key={stage}
            data-stage={stage}
            aria-label={`${label}, ${cards.length}`}
            className="bg-muted/30 flex w-60 shrink-0 flex-col gap-2 rounded-xl p-2"
          >
            <h2 className="text-muted-foreground px-1 text-xs font-semibold">
              {label} <span className="tabular-nums">{cards.length}</span>
            </h2>
            {cards.length === 0 ? (
              <p className="text-muted-foreground px-1 text-xs">Nobody here.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cards.map((row) => (
                  <CandidateCard key={row.id} row={row} now={now} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </ScrollRegion>
  );
}

export function CandidateTable({
  rows,
  now,
  role = true,
}: {
  rows: CandidateRow[];
  now: Date;
  /** False on a requisition's own page. */
  role?: boolean;
}) {
  return (
    <ScrollRegion label="Candidates" className="rounded-xl border">
      <table className="w-full text-[13px]" aria-label="Candidates">
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            {[
              "Candidate",
              ...(role ? ["Role"] : []),
              "Stage",
              "Recruiter",
              "Source",
            ].map((h) => (
              <th key={h} scope="col" className={TH}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              data-candidate={row.id}
              data-stage={row.stage}
              className="border-t"
            >
              <td className={`${TD} max-w-72`}>
                <Link href={`/hiring/candidates/${row.id}`} className={LINK}>
                  {row.name}
                </Link>
              </td>
              {role ? (
                <td className={`${TD} max-w-72 break-words`}>
                  {row.requisition?.role_title ?? "Not available"}
                </td>
              ) : null}
              <td className={TD}>
                <StatusChip enumName="candidate_stage" value={row.stage} />
                <span className="text-muted-foreground block text-xs">
                  {stageAge(row.stage_at, now)}
                </span>
              </td>
              <td className={TD}>{row.owner?.name ?? "Not chosen"}</td>
              <td className={`${TD} max-w-72 break-words`}>
                {row.source ?? "Not recorded"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

export function History({ rows }: { rows: HistoryRow[] }) {
  if (rows.length === 0) return <Note>No stage is recorded yet.</Note>;
  return (
    <ol className="divide-y">
      {rows.map((h) => (
        <li
          key={`${h.moved_at}-${h.to_stage}`}
          data-history={h.to_stage}
          className="flex flex-col gap-0.5 py-2 text-sm"
        >
          <span>
            {h.from_stage
              ? `${enumLabel("candidate_stage", h.from_stage)} to ${enumLabel("candidate_stage", h.to_stage)}`
              : `Added as ${enumLabel("candidate_stage", h.to_stage).toLowerCase()}`}
          </span>
          <span className="text-muted-foreground text-xs">
            {formatDateTime(h.moved_at)} · {h.moved_by_name ?? "Not recorded"}
          </span>
          {h.note ? (
            <span className="break-words whitespace-pre-line">{h.note}</span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

// --------------------------------------------------------------- interviews

/** When it is, in India time, or by when it is wanted. */
export function When({ interview: i }: { interview: Interview }) {
  if (i.starts_at) return <>{formatDateTime(i.starts_at)} (India time)</>;
  return i.wanted_by ? (
    <>Hold it by {dayText(i.wanted_by)}</>
  ) : (
    <>No day agreed</>
  );
}

export function InterviewTable({ rows }: { rows: Interview[] }) {
  return (
    <ScrollRegion label="Interviews" className="rounded-xl border">
      <table className="w-full text-[13px]" aria-label="Interviews">
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            {["Candidate", "When", "Interviewers", "State"].map((h) => (
              <th key={h} scope="col" className={TH}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((i) => (
            <tr
              key={i.interview_id}
              data-interview={i.interview_id}
              data-status={i.status}
              className="border-t"
            >
              <td className={`${TD} max-w-72`}>
                <Link
                  href={`/hiring/candidates/${i.candidate_id}`}
                  className={LINK}
                >
                  {i.candidate_name}
                </Link>
                <span className="text-muted-foreground block text-xs break-words">
                  {i.role_title}
                </span>
              </td>
              <td className={TD}>
                <When interview={i} />
              </td>
              <td className={TD}>
                {i.panel
                  .map((p) => p.name ?? "Name not available")
                  .join(", ") || "Not chosen yet"}
              </td>
              <td className={TD}>{interviewWord(i)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

/** Who sent feedback, and what the reader may read of it. */
export function Feedback({
  interview,
  hidden,
}: {
  interview: Interview;
  /** The reader is an interviewer who has not sent their own yet. */
  hidden: boolean;
}) {
  if (interview.panel.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {interview.panel.map((p) => (
        <li key={p.person_id} data-feedback={p.sent_at ? "sent" : "waiting"}>
          <span className="font-medium">{p.name ?? "Name not available"}</span>
          {": "}
          {!p.sent_at
            ? "not sent yet"
            : p.recommendation
              ? RECOMMENDATION_LABEL[p.recommendation]
              : hidden
                ? "sent. You read it after sending yours"
                : "sent"}
          {p.notes ? (
            <p className="break-words whitespace-pre-line">{p.notes}</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
