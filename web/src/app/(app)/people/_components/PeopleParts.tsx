import { Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { BarLine } from "@/components/data/Bar";
import { EmptyState } from "@/components/data/EmptyState";
import { Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { FormSelect } from "@/components/forms/FormSelect";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { Button } from "@/components/ui/button";
import { APP_ROLES, ENUM_VALUES, enumLabel, roleLabel } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  cancelLabel,
  daysText,
  type DirectoryFilters,
  type DirectoryRow,
  type HrRequestRow,
  LEAVE_LABEL,
  type LeaveRow,
  type Place,
  type PolicyRow,
  type PolicySummary,
  responseText,
  workingDaysText,
} from "../_lib/model";
import {
  AcknowledgeButton,
  GiveToHrForm,
  HrRequestButtons,
  LeaveButtons,
} from "./PeopleForms";

/** A titled part of a page: the heading above, a white card below. */
export function Card({
  title,
  id,
  children,
}: {
  title: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <Section id={`${id}-section`} headingId={id} title={title}>
      {children}
    </Section>
  );
}

export function TabLinks({
  label,
  tabs,
  current,
}: {
  label: string;
  tabs: readonly { id: string; label: string; href: string }[];
  current: string;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1">
      {tabs.map((t) => (
        <FilterLink key={t.id} href={t.href} active={t.id === current}>
          {t.label}
        </FilterLink>
      ))}
    </nav>
  );
}

/**
 * Remarks and alerts on a person are HR's (docs/03 §1, docs/04): HR gets the
 * badges, everyone else would only be refused.
 */
export function PersonBadges({
  person,
  alert,
  show,
  place = "People",
}: {
  person: Place;
  alert?: AlertBadgeCount;
  show: boolean;
  place?: string;
}) {
  if (!show) return null;
  return (
    <span className="group/badge inline-flex items-center gap-1">
      <ThreadBadge
        recordType="person"
        recordId={person.id}
        label={person.name}
        startPageKey="people"
        goTo={`/people/${person.id}`}
        place={place}
      />
      <AlertBadge label={person.name} count={alert} />
    </span>
  );
}

export const personAnchor = (id: string) =>
  keyId({ recordType: "person", recordId: id, pageKey: null, anchor: null });

// ---------------------------------------------------------------- directory

/** Of Access mapping (/admin/people-roles); /people has the FilterBar. */
export function DirectoryFilterForm({
  filters,
  departments,
  leavers,
  page,
}: {
  filters: DirectoryFilters;
  departments: Place[];
  leavers: boolean;
  /** The page that shows what was found. */
  page: string;
}) {
  const select = "w-full sm:w-44";
  return (
    <form
      action={page}
      method="get"
      role="search"
      aria-label="Find people"
      className="flex flex-wrap items-end gap-3"
    >
      <label className="flex w-full flex-col gap-1 text-sm font-medium sm:w-60">
        Search
        <input
          key={filters.q}
          type="search"
          name="q"
          maxLength={80}
          placeholder="Name, email or designation"
          defaultValue={filters.q}
          className={`${INPUT} font-normal`}
        />
      </label>
      <label className={`flex flex-col gap-1 text-sm font-medium ${select}`}>
        Department
        <FormSelect
          name="department"
          defaultValue={filters.department}
          className={`${INPUT} font-normal`}
        >
          <option value="">Every department</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </FormSelect>
      </label>
      <label className={`flex flex-col gap-1 text-sm font-medium ${select}`}>
        Role
        <FormSelect
          name="role"
          defaultValue={filters.role}
          className={`${INPUT} font-normal`}
        >
          <option value="">Every role</option>
          {APP_ROLES.map((role) => (
            <option key={role} value={role}>
              {roleLabel(role)}
            </option>
          ))}
        </FormSelect>
      </label>
      <label className={`flex flex-col gap-1 text-sm font-medium ${select}`}>
        Status
        <FormSelect
          name="status"
          defaultValue={filters.status}
          className={`${INPUT} font-normal`}
        >
          <option value="">Everyone here now</option>
          {(leavers
            ? ENUM_VALUES.employment_status
            : (["onboarding", "active"] as const)
          ).map((status) => (
            <option key={status} value={status}>
              {enumLabel("employment_status", status)}
            </option>
          ))}
        </FormSelect>
      </label>
      <Button type="submit" variant="outline">
        <Search aria-hidden="true" />
        Find
      </Button>
    </form>
  );
}

/** HR's column: whether the joining documents are in. No percentage is stored, so none is shown. */
const RECORD = {
  in: "Complete",
  out: "Missing",
  unknown: "No checklist",
} as const;

/**
 * The employee master (P:1476). `record`, for HR: whose joining documents are
 * in; "unread" when that could not be read.
 */
export function DirectoryTable({
  rows,
  alerts,
  badges,
  record = null,
}: {
  rows: DirectoryRow[];
  alerts: Map<string, AlertBadgeCount>;
  badges: boolean;
  record?: Map<string, boolean> | "unread" | null;
}) {
  return (
    <Table label="People directory" stack>
      <thead>
        <tr>
          <Th>Person</Th>
          <Th>Role</Th>
          <Th>Manager</Th>
          <Th>Status</Th>
          {record ? <Th>Record</Th> : null}
          {badges ? (
            <Th>
              <span className="sr-only">Remarks and alerts</span>
            </Th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const papers =
            record === null || record === "unread"
              ? undefined
              : record.get(row.id);
          return (
            <tr
              key={row.id}
              data-person={row.id}
              data-remark-anchor={personAnchor(row.id)}
              className="group/badge"
            >
              <Td>
                <Link
                  href={`/people/${row.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {row.name}
                </Link>
                <span className="text-muted-foreground block text-xs">
                  {row.email}
                </span>
                <span className="text-muted-foreground block text-xs">
                  {row.phone ?? "No work phone"}
                </span>
              </Td>
              <Td l="Role">
                {roleLabel(row.role)} ·{" "}
                {row.department?.name ?? "No department"}
                <span className="text-muted-foreground block text-xs">
                  {row.designation ?? "Designation not recorded"} ·{" "}
                  {row.unit?.name ?? "Unit not recorded"}
                </span>
              </Td>
              <Td l="Manager">{row.manager?.name ?? "No manager"}</Td>
              <Td l="Status">
                <StatusChip enumName="employment_status" value={row.status} />
              </Td>
              {record ? (
                <Td
                  l="Record"
                  data-record={
                    papers === undefined ? "unknown" : String(papers)
                  }
                  className={
                    papers === false
                      ? "text-status-critical font-medium"
                      : papers === undefined
                        ? "text-muted-foreground"
                        : undefined
                  }
                >
                  {record === "unread"
                    ? "Not loaded"
                    : papers === undefined
                      ? RECORD.unknown
                      : papers
                        ? RECORD.in
                        : RECORD.out}
                </Td>
              ) : null}
              {badges ? (
                <Td>
                  <PersonBadges person={row} alert={alerts.get(row.id)} show />
                </Td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

/** People in each unit now, a bar for each (P:1477). */
export function Headcount({
  lines,
}: {
  lines: { id: string; name: string; people: number }[];
}) {
  const most = Math.max(1, ...lines.map((l) => l.people));
  return (
    <ul>
      {lines.map((line) => (
        <li key={line.id} data-headcount={line.people}>
          <BarLine
            label={line.name}
            percent={(line.people / most) * 100}
            text={String(line.people)}
          />
        </li>
      ))}
    </ul>
  );
}

// -------------------------------------------------------------------- leave

/** Leave requests as a list. `own` rows are the viewer's: they withdraw or cancel, never decide. */
export function LeaveList({
  rows,
  own,
  hr,
  today,
  badges,
  named = true,
  empty,
}: {
  rows: LeaveRow[];
  own: boolean;
  /** The viewer keeps the records (HR, the Business Head, the Founder): they cancel other people's leave, also once it has started. */
  hr: boolean;
  /** Today in India, YYYY-MM-DD. */
  today: string;
  badges: boolean;
  /** False on the person's own profile, where the name is the heading. */
  named?: boolean;
  empty: string;
}) {
  if (rows.length === 0)
    return <p className="text-muted-foreground text-sm">{empty}</p>;
  return (
    <ul className="divide-y">
      {rows.map((row) => {
        const days = daysText(row.from_date, row.to_date);
        const about = `${row.person.name}, ${days}`;
        return (
          <li
            key={row.id}
            data-leave={row.id}
            data-status={row.status}
            className="flex flex-col gap-1.5 py-3 text-sm"
          >
            <div className="flex flex-wrap items-center gap-2">
              {named && !own ? (
                <Link
                  href={`/people/${row.person.id}?tab=leave`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {row.person.name}
                </Link>
              ) : null}
              <span className="font-medium">{days}</span>
              <StatusChip enumName="leave_status" value={row.status} />
              <PersonBadges person={row.person} show={badges && named} />
            </div>
            <p className="text-muted-foreground">
              {LEAVE_LABEL[row.kind] ?? row.kind} ·{" "}
              {workingDaysText(row.working_days)} · asked{" "}
              {formatDate(row.created_at)}
              {row.decided_at
                ? ` · decided by ${row.decider?.name ?? "someone not recorded"} on ${formatDate(row.decided_at)}`
                : ""}
            </p>
            {row.reason ? <p className="break-words">{row.reason}</p> : null}
            <LeaveButtons
              id={row.id}
              seen={row.updated_at}
              about={about}
              decide={!own && row.can_decide}
              cancel={cancelLabel(row, { own, hr, today })}
            />
            {row.status === "pending" && (own || !row.can_decide) ? (
              <p className="text-muted-foreground">
                {row.decides
                  ? `${row.decides} decides.`
                  : "Somebody else decides this one."}
              </p>
            ) : null}
            {own &&
            row.status === "approved" &&
            row.from_date <= today &&
            row.to_date >= today ? (
              <p className="text-muted-foreground">
                This leave has started. Ask HR if it has to change.
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

// -------------------------------------------------------------- HR requests

/** The first words, to tell one's own requests apart in a button's name. */
function shortText(text: string | null): string {
  const line = (text ?? "").replace(/\s+/g, " ").trim();
  return line.length > 60 ? `${line.slice(0, 57)}...` : line;
}

export function HrRequestList({
  rows,
  own,
  canAnswer,
  badges = false,
  now,
  empty,
}: {
  rows: HrRequestRow[];
  own: boolean;
  /** HR, the Business Head and the Founder, on other people's requests. */
  canAnswer: boolean;
  /** Remarks and alerts on a person are HR's. */
  badges?: boolean;
  now: Date;
  empty: string;
}) {
  if (rows.length === 0)
    return <p className="text-muted-foreground text-sm">{empty}</p>;
  return (
    <ul className="divide-y">
      {rows.map((row) => {
        const response = responseText(row, now);
        const open = row.status === "open" || row.status === "in_progress";
        return (
          <li
            key={row.id}
            data-hr-request={row.id}
            data-status={row.status}
            className="flex flex-col gap-1.5 py-3 text-sm"
          >
            <div className="flex flex-wrap items-center gap-2">
              {own ? null : (
                <Link
                  href={`/people/${row.person.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {row.person.name}
                </Link>
              )}
              <StatusChip enumName="request_status" value={row.status} />
              <PersonBadges person={row.person} show={badges} />
            </div>
            {row.founder_only ? (
              <p className="font-medium" data-founder-only="">
                {own
                  ? "Only you and the Founder read this."
                  : "Only you and the person who wrote it read this. HR, the Business Head and who covers for you do not see that it is there."}
              </p>
            ) : null}
            <p className="break-words whitespace-pre-line">
              {row.summary ?? (
                <span className="text-muted-foreground">
                  Only the person, HR, the Business Head and the Founder read
                  the text.
                </span>
              )}
            </p>
            <p className="text-muted-foreground">
              Asked {formatDate(row.created_at)} ·{" "}
              <span
                className={
                  response.late ? "text-status-critical font-medium" : undefined
                }
              >
                {response.word}
              </span>
              {open && row.due_at ? `, by ${formatDateTime(row.due_at)}` : ""}
              {row.resolved_at ? ` on ${formatDate(row.resolved_at)}` : ""}
            </p>
            {open && (own || canAnswer) ? (
              <HrRequestButtons
                id={row.id}
                seen={row.updated_at}
                about={
                  own
                    ? `your request: ${shortText(row.summary)}`
                    : `request of ${row.person.name}`
                }
                status={row.status}
                mine={own}
              />
            ) : null}
            {open && !own && row.founder_only ? (
              <GiveToHrForm
                id={row.id}
                seen={row.updated_at}
                about={`request of ${row.person.name}`}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

// ----------------------------------------------------------------- policies

export function MyPolicies({ rows }: { rows: PolicyRow[] }) {
  if (rows.length === 0)
    return (
      <p className="text-muted-foreground text-sm">
        No policy is assigned to you yet.
      </p>
    );
  return (
    <ul className="divide-y">
      {rows.map((row) => (
        <li
          key={row.id}
          data-policy={row.id}
          className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm"
        >
          <span className="min-w-48 flex-1 break-words">
            <span className="font-medium">{row.policy}</span>
            <span className="text-muted-foreground block">
              Assigned {formatDate(row.assigned_on)} ·{" "}
              {row.acknowledged_at
                ? `acknowledged ${formatDate(row.acknowledged_at)}`
                : "not acknowledged yet"}
            </span>
          </span>
          {row.acknowledged_at ? null : (
            <AcknowledgeButton id={row.id} policy={row.policy} />
          )}
        </li>
      ))}
    </ul>
  );
}

/** HR: per policy, how many acknowledged it and who has not. */
export function PolicyProgress({ lines }: { lines: PolicySummary[] }) {
  if (lines.length === 0)
    return (
      <EmptyState title="No policy assigned yet" headingLevel={3}>
        Assign one below, or tick policies in the New joiner panel.
      </EmptyState>
    );
  return (
    <ul className="divide-y">
      {lines.map((line) => (
        <li
          key={line.policy}
          data-policy-line=""
          className="flex flex-col gap-1 py-3 text-sm"
        >
          <span className="font-medium break-words">{line.policy}</span>
          <span className="text-muted-foreground">
            {line.acknowledged} of {line.assigned} acknowledged
          </span>
          {line.waiting.length === 0 ? null : (
            <details>
              <summary className="text-link w-fit cursor-pointer font-medium">
                {line.waiting.length} not yet
                <span className="sr-only"> on {line.policy}</span>
              </summary>
              <ul className="mt-2 flex flex-col gap-1">
                {line.waiting.map((row) => (
                  <li key={row.id}>
                    <Link
                      href={`/people/${row.person.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {row.person.name}
                    </Link>
                    <span className="text-muted-foreground">
                      , assigned {formatDate(row.assigned_on)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
