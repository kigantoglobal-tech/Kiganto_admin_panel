import type { Metadata } from "next";
import type { ReactNode } from "react";
import { dayText, UUID } from "@/app/(app)/decisions/_lib/registers";
import { Card } from "@/app/(app)/people/_components/PeopleParts";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { StatusChip } from "@/components/data/StatusChip";
import { SaidArea } from "@/components/forms/SaidArea";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import {
  AddCandidateForm,
  DecideForm,
  EditRequisitionForm,
  Fold,
  RequisitionStatusForm,
} from "../_components/HiringForms";
import {
  CandidateTable,
  Facts,
  NoHiring,
  NotHere,
  Note,
  RequisitionHistory,
} from "../_components/HiringParts";
import {
  loadCandidates,
  loadDepartments,
  loadRecruiters,
  loadRequisition,
  loadRequisitionEvents,
} from "../_lib/data";
import {
  approvesRequisitions,
  HIRING_ROLES,
  isClosed,
  lastChange,
  openFor,
  raisesRequisitions,
  readsEmails,
  type Requisition,
  type RequisitionEvent,
  runsHiring,
  takesCandidates,
} from "../_lib/model";

export const metadata: Metadata = { title: "Requisition · Kiganto OS" };

/** One requisition: what is asked for, its approval, its status, and its candidates (docs/02 F21). */
export default async function RequisitionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  if (!HIRING_ROLES.includes(me.role)) return <NoHiring />;
  const { id } = await params;
  const r = UUID.test(id) ? await loadRequisition(id) : null;
  if (r === "error")
    return (
      <ErrorState description="The requisition could not be loaded. Try again in a moment." />
    );
  if (!r) return <NotHere what="requisition" />;

  const writes = raisesRequisitions(me.role);
  const edits = writes && !isClosed(r.status);
  const adds = writes && takesCandidates(r.status);
  const [events, departments, recruiters, candidates, out] = await Promise.all([
    loadRequisitionEvents(r.id),
    edits ? loadDepartments() : [],
    adds ? loadRecruiters() : [],
    loadCandidates({ requisition: r.id, out: false }),
    loadCandidates({ requisition: r.id, out: true }),
  ]);
  const people = candidates && out ? [...candidates.rows, ...out.rows] : null;
  const draft = r.status === "draft";
  const changed = events ? lastChange(events) : null;
  return (
    <Page>
      <header>
        <PageHead
          title={r.role_title}
          lede={
            <>
              {r.department?.name ?? "Department not recorded"} · raised by{" "}
              {r.requester?.name ?? "someone not recorded"} on{" "}
              {formatDate(r.created_at)}
              {changed
                ? ` · role, department or reason last changed by ${changed.person?.name ?? "someone not recorded"} on ${formatDate(changed.at)}`
                : ""}
              {events === null ? " · who changed it could not be loaded" : ""}
            </>
          }
          actions={
            <StatusChip enumName="requisition_status" value={r.status} />
          }
        />
      </header>
      <Cols
        main={
          <>
            <Card id="requisition-details" title="What is asked for">
              <Facts facts={facts(r)} />
            </Card>
            {draft ? (
              <Approval
                r={r}
                approver={approvesRequisitions(me.role)}
                tellsFounder={
                  me.role === "business_head" &&
                  (r.own ||
                    (events ?? []).some(
                      (e) =>
                        e.kind === "changed" && e.person?.id === me.person.id,
                    ))
                }
                changed={changed}
              />
            ) : null}
            <Card id="requisition-candidates" title="Candidates">
              {people === null ? (
                <Note>The candidates could not be loaded.</Note>
              ) : people.length === 0 ? (
                <Note>
                  {draft
                    ? "Candidates are added once it is approved."
                    : "No candidates yet."}
                </Note>
              ) : (
                <SaidArea place="requisition-candidates">
                  <CandidateTable
                    rows={people}
                    now={new Date()}
                    viewer={me.role}
                    role={false}
                  />
                </SaidArea>
              )}
              {adds ? (
                recruiters === null ? (
                  <Note>The form to add a candidate could not be loaded.</Note>
                ) : (
                  <Fold label="Add a candidate">
                    <AddCandidateForm
                      requisitionId={r.id}
                      recruiters={recruiters}
                      me={me.role === "talent" ? me.person.id : null}
                      hidesEmail={!readsEmails(me.role)}
                    />
                  </Fold>
                )
              ) : null}
            </Card>
          </>
        }
        side={
          <>
            {!draft && runsHiring(me.role) && r.status !== "cancelled" ? (
              <Card id="requisition-status" title="Status">
                <RequisitionStatusForm
                  key={r.status}
                  id={r.id}
                  status={r.status}
                  about={r.role_title}
                />
              </Card>
            ) : null}
            {edits ? (
              <Card id="requisition-edit" title="Edit">
                {departments === null ? (
                  <Note>The form could not be loaded.</Note>
                ) : (
                  <Fold label="Change what is asked for">
                    {draft ? null : (
                      <Note>
                        The department, role and reason stay as approved. Raise
                        a new requisition to change them.
                      </Note>
                    )}
                    <EditRequisitionForm
                      id={r.id}
                      approved={!draft}
                      departments={
                        r.department &&
                        !departments.some((d) => d.id === r.department?.id)
                          ? [...departments, r.department]
                          : departments
                      }
                      current={{
                        department_id: r.department?.id ?? "",
                        role_title: r.role_title,
                        skills: r.skills,
                        urgency: r.urgency,
                        reason: r.reason,
                      }}
                    />
                  </Fold>
                )}
              </Card>
            ) : null}
            <Card id="requisition-history" title="History">
              {events === null ? (
                <Note>The history could not be loaded.</Note>
              ) : (
                <RequisitionHistory rows={events} />
              )}
            </Card>
          </>
        }
      />
    </Page>
  );
}

function facts(r: Requisition): [string, ReactNode][] {
  return [
    ["Hiring manager", r.manager?.name ?? "No department lead"],
    ["Open for", openFor(r)],
    ["Urgency", enumLabel("priority", r.urgency)],
    ["Skills", r.skills ?? "Not recorded"],
    ["Why", r.reason ?? "Not recorded"],
    [
      "Approval",
      r.approved_at
        ? `${r.approver?.name ?? "Name not available"}, ${formatDate(r.approved_at)}`
        : r.status === "draft"
          ? "Waiting"
          : "Not approved",
    ],
    ["First shortlist", dayText(r.first_shortlist_on, "Not yet")],
    ...(r.decision_note
      ? ([["Reason given", r.decision_note]] as [string, ReactNode][])
      : []),
    ...(r.closed_at
      ? ([["Closed", formatDate(r.closed_at)]] as [string, ReactNode][])
      : []),
  ];
}

/** The Founder or the Business Head decides, their own too; the Founder hears of the Business Head's own (docs/02 F21). */
function Approval({
  r,
  approver,
  tellsFounder,
  changed,
}: {
  r: Requisition;
  approver: boolean;
  tellsFounder: boolean;
  changed: RequisitionEvent | null;
}) {
  return (
    <Card id="requisition-approval" title="Approval">
      {changed ? (
        <p className="text-sm break-words">
          Raised by {r.requester?.name ?? "someone not recorded"}. What is asked
          for was last changed by{" "}
          {changed.person?.name ?? "someone not recorded"}: see the history
          below.
        </p>
      ) : null}
      {approver ? (
        <>
          {tellsFounder ? (
            <Note>
              {r.own
                ? "You raised it yourself."
                : "You changed what is asked for yourself."}{" "}
              The Founder is told when you approve it.
            </Note>
          ) : null}
          <DecideForm id={r.id} version={r.updated_at} about={r.role_title} />
        </>
      ) : (
        <Note>Waiting for the Founder or the Business Head.</Note>
      )}
      {r.own ? (
        <RequisitionStatusForm id={r.id} status="draft" about={r.role_title} />
      ) : null}
    </Card>
  );
}
