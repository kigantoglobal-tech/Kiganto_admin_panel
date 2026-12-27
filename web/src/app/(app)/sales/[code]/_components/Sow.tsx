import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatDate, formatDateTime } from "@/lib/format";
import { ActionButton } from "../../_components/ActionButton";
import { NONE, words } from "../../_components/fields";
import { dealHref, personText } from "../../_components/Pipeline";
import { type FieldSpec, RecordForm } from "../../_components/RecordForm";
import { SowApproval } from "../../_components/SowApproval";
import { HIDDEN, type SalesAccess } from "../../_lib/access";
import type { DealPage, SowLine } from "../../_lib/data";
import type { Values } from "../../_lib/errors";
import {
  currentSow,
  SOW_OPEN,
  SOW_WAITING,
  sowStep,
  type SowStatus,
} from "../../_lib/sow-approval";
import {
  approveSow,
  askSowApproval,
  createSow,
  type DealRef,
  draftSow,
  draftSowLine,
  saveSow,
  saveSowLine,
  sendSow,
  signSow,
  takeOffSowLine,
  withdrawSow,
} from "../../actions";
import { Fact, Facts, FileLink, Muted, Section } from "./parts";

/** The SOW's step as a chip, in the same look as StatusChip. */
function SowChip({
  status,
  withdrawn,
}: {
  status: SowStatus;
  withdrawn: boolean;
}) {
  const step = sowStep(status);
  const tone = step.tone;
  const label = withdrawn ? "Withdrawn" : step.label;
  const colour = {
    ok: "text-status-ok",
    attention: "text-status-attention",
    critical: "text-status-critical",
    info: "text-status-info",
    neutral: "text-muted-foreground",
  }[tone];
  return (
    <span
      data-tone={tone}
      className={`bg-card inline-flex h-5 items-center rounded-full border px-2 text-xs font-medium ${colour}`}
    >
      {label}
    </span>
  );
}

function lineValues(line: SowLine): Values {
  return {
    service_id: line.service_id,
    deliverable: line.deliverable,
    quantity_per_month: words(line.quantity_per_month),
    unit: words(line.unit),
    owner_department_id: words(line.owner_department_id),
    timeline: words(line.timeline),
    exclusions: words(line.exclusions),
    acceptance_criteria: words(line.acceptance_criteria),
    goal_metric: words(line.goal_metric),
  };
}

/** SOW (docs/02 F3, F6): its lines, the approval, the client's signature. The anchor #sow is fixed. */
export function Sow({
  page,
  dealRef,
  access,
  now,
}: {
  page: DealPage;
  dealRef: DealRef;
  access: SalesAccess;
  now: Date;
}) {
  const { sows, sowLines, sowSeen, services, departments, names } = page;
  const latest = currentSow(sows);
  if (!access.seesSow) {
    return (
      <Section id="sow" title="SOW">
        <Muted>{HIDDEN}</Muted>
      </Section>
    );
  }
  const serviceName = (id: string) =>
    services.find((item) => item.id === id)?.name ?? "Service not known";
  const lineFields: FieldSpec[] = [
    {
      name: "service_id",
      label: "Service",
      type: "select",
      required: true,
      options: [
        { value: "", label: "Choose a service" },
        ...services.map((item) => ({ value: item.id, label: item.name })),
      ],
    },
    { name: "deliverable", label: "Deliverable", required: true },
    { name: "quantity_per_month", label: "How many a month", type: "number" },
    { name: "unit", label: "Unit", hint: "For example static creatives." },
    {
      name: "owner_department_id",
      label: "Delivered by",
      type: "select",
      options: [
        NONE,
        ...departments.map((item) => ({ value: item.id, label: item.name })),
      ],
    },
    { name: "timeline", label: "Timeline" },
    { name: "exclusions", label: "Not included", type: "textarea" },
    {
      name: "acceptance_criteria",
      label: "How the client accepts it",
      type: "textarea",
    },
    { name: "goal_metric", label: "Goal", wide: true },
  ];
  const open = latest !== undefined && SOW_OPEN.includes(latest.status);
  const approvalNames = {
    ...names,
    ...Object.fromEntries(
      [...services, ...departments].flatMap((item) => [
        [item.code, item.name],
        [item.id, item.name],
      ]),
    ),
  };

  return (
    <Section id="sow" title="SOW">
      {!latest ? (
        <Muted>
          Not written yet. The Business Head or the Founder approves the SOW,
          then the client signs it. Only then can the deal go to onboarding.
        </Muted>
      ) : null}
      {sows.map((sow) => {
        const lines = sowLines.filter((line) => line.sow_id === sow.id);
        const isLatest = sow.id === latest?.id;
        const editable = access.editsSow && isLatest && open;
        const approved = editable && sow.approved_at !== null;
        // Only while it is being written: a draft saved by itself must never clear an approval or change what waits for one.
        const drafts = editable && sow.status === "draft" && !approved;
        return (
          <div
            key={sow.id}
            data-sow={sow.version}
            className="flex flex-col gap-3 rounded-lg border p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">Version {sow.version}</h3>
              <SowChip
                status={sow.status}
                // Only a version that was signed keeps its signing date when it is replaced.
                withdrawn={
                  sow.status === "superseded" && sow.signed_on === null
                }
              />
            </div>
            <Facts>
              <Fact label="Written by">
                {personText(sow.written_by, names, "Not recorded")}
              </Fact>
              <Fact label="Sent to the client">
                {formatDate(sow.sent_on, { now, missing: "Not sent yet" })}
              </Fact>
              <Fact label="Signed">
                {sow.signed_on
                  ? `${formatDate(sow.signed_on, { now })} by ${sow.client_signatory ?? "someone not recorded"}`
                  : "Not signed yet"}
              </Fact>
              <Fact label="Signed file">
                <FileLink
                  url={sow.signed_file_url}
                  missing="No file yet"
                  label="Open signed SOW"
                />
              </Fact>
              <Fact label="Reporting">
                {sow.reporting_cadence ?? "Not set yet"}
              </Fact>
              <Fact label="SOW file">
                <FileLink
                  url={sow.file_url}
                  missing="No file yet"
                  label="Open SOW file"
                />
              </Fact>
              <Fact label="Work starts">
                {formatDate(sow.start_on, { now, missing: "Not set yet" })}
              </Fact>
              <Fact label="Work ends">
                {formatDate(sow.end_on, { now, missing: "No end date" })}
              </Fact>
              <Fact label="Approval">
                {sow.approved_at
                  ? `Approved by ${personText(sow.approved_by, names, "someone not recorded")}, ${formatDateTime(sow.approved_at, { now })}`
                  : sow.status === SOW_WAITING
                    ? "Waiting for the Business Head or the Founder"
                    : "Not approved"}
              </Fact>
            </Facts>
            {lines.length === 0 ? (
              <Muted>No lines yet. Add one line for each deliverable.</Muted>
            ) : (
              <ul
                aria-label={`Lines of SOW version ${sow.version}`}
                className="flex flex-col gap-2"
              >
                {lines.map((line) => (
                  <li
                    key={line.id}
                    id={`sow-line-${line.id}`}
                    className="group/badge flex flex-col gap-2 border-t pt-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        {serviceName(line.service_id)}: {line.deliverable}
                      </span>
                      <ThreadBadge
                        recordType="opportunity"
                        recordId={dealRef.id}
                        anchor={`sow_item:${line.id}`}
                        label={`${line.deliverable} · ${page.deal.company_name}`}
                        startPageKey="sales"
                        goTo={`${dealHref(dealRef.code)}#sow`}
                      />
                    </div>
                    <span className="text-muted-foreground">
                      {line.quantity_per_month === null
                        ? "Quantity not set"
                        : `${line.quantity_per_month} ${line.unit ?? ""} a month`}
                      {" · "}
                      {departments.find(
                        (item) => item.id === line.owner_department_id,
                      )?.name ?? "No department yet"}
                      {line.timeline ? ` · ${line.timeline}` : ""}
                      {line.exclusions
                        ? ` · Not included: ${line.exclusions}`
                        : ""}
                      {line.goal_metric ? ` · Goal: ${line.goal_metric}` : ""}
                    </span>
                    {editable ? (
                      <RecordForm
                        title={`Edit SOW line: ${line.deliverable}`}
                        openLabel={`Edit ${line.deliverable}`}
                        fields={lineFields}
                        initial={lineValues(line)}
                        base={line.updated_at}
                        action={saveSowLine.bind(
                          null,
                          dealRef,
                          sow.id,
                          line.id,
                        )}
                        draft={
                          drafts
                            ? draftSowLine.bind(null, dealRef, sow.id, line.id)
                            : undefined
                        }
                        submitLabel="Save line"
                      />
                    ) : null}
                    {editable ? (
                      <div>
                        <ActionButton
                          label="Take off"
                          name={`Take off ${line.deliverable}`}
                          action={takeOffSowLine.bind(
                            null,
                            dealRef,
                            line.id,
                            line.updated_at,
                          )}
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {editable && lines.length > 0 ? (
              <Muted>
                Take off a line that was added by mistake. It no longer counts
                in this SOW, and it is not copied to the next version. If the
                SOW is approved, taking a line off clears the approval.
              </Muted>
            ) : null}
            {/* P2-T04 (monthly deliverables): planned against delivered for each signed line goes here. */}

            {isLatest &&
            access.approvesSow &&
            sow.status === SOW_WAITING &&
            !sowSeen ? (
              <p role="alert" className="text-status-critical text-sm">
                The values to approve could not be loaded. Reload the page to
                approve this SOW.
              </p>
            ) : null}
            {isLatest && sowSeen ? (
              <SowApproval
                seen={sowSeen}
                names={approvalNames}
                action={approveSow.bind(null, dealRef, sow.id)}
              />
            ) : null}

            {editable ? (
              <>
                {approved ? (
                  <Muted>
                    This SOW is approved. If you change it now, it needs a new
                    approval before the client signs.
                  </Muted>
                ) : null}
                <RecordForm
                  title="Add a SOW line"
                  openLabel="Add a line"
                  fields={lineFields}
                  adds
                  action={saveSowLine.bind(null, dealRef, sow.id, null)}
                  submitLabel="Save line"
                />
                <RecordForm
                  title="SOW file, dates and reporting"
                  openLabel="Edit file, dates and reporting"
                  fields={[
                    {
                      name: "file_url",
                      label: "SOW file (Drive)",
                      type: "url",
                      wide: true,
                    },
                    { name: "start_on", label: "Work starts", type: "date" },
                    {
                      name: "end_on",
                      label: "Work ends",
                      type: "date",
                      hint: "Empty means it keeps running.",
                    },
                    {
                      name: "reporting_cadence",
                      label: "Reporting",
                      wide: true,
                      hint: "For example a daily report and a monthly review.",
                    },
                  ]}
                  initial={{
                    file_url: words(sow.file_url),
                    start_on: words(sow.start_on),
                    end_on: words(sow.end_on),
                    reporting_cadence: words(sow.reporting_cadence),
                  }}
                  base={sow.updated_at}
                  action={saveSow.bind(null, dealRef, sow.id)}
                  draft={
                    drafts ? draftSow.bind(null, dealRef, sow.id) : undefined
                  }
                  submitLabel="Save SOW"
                />
                {sow.status === "draft" ? (
                  <ActionButton
                    label="Send for approval"
                    variant="default"
                    action={askSowApproval.bind(
                      null,
                      dealRef,
                      sow.id,
                      sow.updated_at,
                    )}
                  />
                ) : null}
                {approved && sow.status !== "sent" ? (
                  <RecordForm
                    title="Mark the SOW as sent"
                    openLabel="Mark SOW as sent"
                    fields={[
                      {
                        name: "sent_on",
                        label: "Sent on",
                        type: "date",
                        required: true,
                      },
                    ]}
                    base={sow.updated_at}
                    action={sendSow.bind(null, dealRef, sow.id)}
                    submitLabel="Save as sent"
                  />
                ) : null}
                {approved ? (
                  <RecordForm
                    title="Mark the SOW as signed"
                    openLabel="Mark SOW as signed"
                    fields={[
                      {
                        name: "signed_on",
                        label: "Signed on",
                        type: "date",
                        required: true,
                      },
                      {
                        name: "client_signatory",
                        label: "Signed by (client)",
                        required: true,
                      },
                      {
                        name: "signed_file_url",
                        label: "Signed SOW file (Drive)",
                        type: "url",
                        required: true,
                        wide: true,
                      },
                    ]}
                    base={sow.updated_at}
                    action={signSow.bind(null, dealRef, sow.id)}
                    submitLabel="Save as signed"
                  />
                ) : null}
                <ActionButton
                  label="Withdraw this version"
                  confirm={{
                    text: `Version ${sow.version} stays in the list as withdrawn and cannot be brought back. ${
                      sows.some((other) => other.status === "signed")
                        ? "The signed version counts again."
                        : "The deal then needs a new version before onboarding."
                    }`,
                    yes: `Yes, withdraw version ${sow.version}`,
                  }}
                  action={withdrawSow.bind(
                    null,
                    dealRef,
                    sow.id,
                    sow.updated_at,
                  )}
                />
              </>
            ) : null}
          </div>
        );
      })}
      {access.editsSow && !open ? (
        <ActionButton
          label={latest ? "New SOW version" : "Write SOW"}
          variant="default"
          confirm={
            latest?.status === "signed"
              ? {
                  text: `Version ${latest.version} is signed. Once you start a new version, the deal cannot go to onboarding or active until the new one is approved and signed, or withdrawn.`,
                  yes: "Yes, start a new version",
                }
              : undefined
          }
          action={createSow.bind(null, dealRef, latest?.id ?? null)}
          again="look"
        />
      ) : null}
    </Section>
  );
}
