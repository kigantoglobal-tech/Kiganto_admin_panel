import Link from "next/link";
import { Chip } from "@/components/data/Chip";
import { StatusChip } from "@/components/data/StatusChip";
import { buttonVariants } from "@/components/ui/button";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { DealRemarks } from "../[code]/_components/DealRemarks";
import { FileLink, Muted } from "../[code]/_components/parts";
import type { SalesAccess } from "../_lib/access";
import type { Call, DealPage } from "../_lib/data";
import { stageRank } from "../_lib/overview-model";
import { currentSow, sowStep } from "../_lib/sow-approval";
import { PIPELINE, TO_LEAVE } from "../_lib/stages";
import { logFollowUp, moveDeal } from "../actions";
import { FOLLOW_UP_FIELDS } from "./fields";
import { dealHref, personText } from "./Pipeline";
import { RecordForm } from "./RecordForm";
import { StageMover } from "./StageMover";

/** Whether the form of a held call is filled in, or a planned one has gone by unrecorded. */
function callNote(call: Call, now: Date): string | null {
  if (call.status === "completed")
    return call.notes_complete === false ? "Notes missing" : null;
  return ["scheduled", "rescheduled"].includes(call.status) &&
    Date.parse(call.scheduled_at) < now.getTime()
    ? "Not recorded yet"
    : null;
}

/**
 * What stands under an opened row (P:1417, P:789): what is left to do, the
 * move, the calls, the growth plan and the SOW. Everything else, with the long
 * forms, is on the deal's page.
 */
export function DealOpened({
  page,
  access,
  now,
}: {
  page: DealPage;
  access: SalesAccess;
  now: Date;
}) {
  const { deal, names, calls, plans, proposals } = page;
  const dealRef = { id: deal.id, code: deal.code };
  const href = dealHref(deal.code);
  const plan = plans[0];
  const sow = currentSow(page.sows);
  const latest = proposals[0];
  return (
    <div
      data-deal-opened={deal.code}
      className="bg-surface-2 flex flex-col gap-4 rounded-lg p-4"
    >
      <div className="text-sm">
        <h3 className="sr-only">{deal.company_name}</h3>
        <p>
          <b className="font-semibold">
            To leave “{enumLabel("opp_stage", deal.stage)}”:
          </b>{" "}
          {TO_LEAVE[deal.stage]}
        </p>
        <Muted>
          Lead owner: {personText(deal.owner_id, names, "not named yet")} ·
          Account Manager:{" "}
          {personText(deal.account_manager_id, names, "not named yet")}
        </Muted>
      </div>
      {access.edit ? (
        <StageMover
          key={deal.id}
          stage={deal.stage}
          checks={page.checks}
          action={moveDeal.bind(null, dealRef)}
          at={href}
        />
      ) : (
        <Muted>Your role reads this deal and does not move it.</Muted>
      )}
      <div className="grid grid-cols-1 gap-x-6 gap-y-4 text-sm lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <h4 className="font-semibold">Calls</h4>
          {calls.length === 0 ? (
            <Muted>No calls planned yet.</Muted>
          ) : (
            <ul className="flex flex-col gap-2">
              {calls.map((call) => {
                const note = callNote(call, now);
                return (
                  <li
                    key={call.id}
                    className="flex flex-wrap items-center gap-x-2 gap-y-1"
                  >
                    <b className="font-medium">
                      {enumLabel("call_kind", call.kind)}
                    </b>
                    <StatusChip enumName="call_status" value={call.status} />
                    {note ? <Chip tone="critical">{note}</Chip> : null}
                    <span className="text-muted-foreground text-[13px]">
                      {formatDateTime(call.held_at ?? call.scheduled_at, {
                        now,
                      })}{" "}
                      IST · {personText(call.owner_id, names, "unclaimed")}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <h4 className="font-semibold">Growth plan</h4>
          {plan ? (
            <>
              <Muted>
                Prepared by {personText(plan.prepared_by, names, "nobody yet")},
                presented by{" "}
                {personText(plan.presented_by, names, "nobody yet")},{" "}
                {formatDate(plan.presented_on, {
                  now,
                  missing: "not presented yet",
                })}
              </Muted>
              <p className="line-clamp-6 wrap-anywhere whitespace-pre-line">
                {plan.proposed_actions ?? "No proposed actions yet"}
              </p>
              <p>
                <FileLink
                  url={plan.file_url}
                  missing="No plan file yet"
                  label="Open plan file"
                />
              </p>
            </>
          ) : (
            <Muted>
              {stageRank(deal.stage) < stageRank("growth_plan")
                ? "Comes after the C2 call."
                : "Not recorded yet."}
            </Muted>
          )}
        </div>
        {access.seesSow &&
        (sow || PIPELINE.indexOf(deal.stage) >= PIPELINE.indexOf("sow")) ? (
          <div className="flex min-w-0 flex-col gap-2 lg:col-span-2">
            <h4 className="font-semibold">Scope of work (SOW)</h4>
            {sow ? (
              <p className="flex flex-wrap items-center gap-2">
                Version {sow.version}
                <Chip tone={sowStep(sow.status).tone}>
                  {sowStep(sow.status).label}
                </Chip>
                <Link
                  href={`${href}#sow`}
                  className="text-link underline underline-offset-4"
                >
                  Open the SOW
                </Link>
              </p>
            ) : (
              <Muted>Not written yet.</Muted>
            )}
          </div>
        ) : null}
      </div>
      {access.edit && latest?.status === "sent" ? (
        <RecordForm
          title="Log a follow-up"
          openLabel="Log a follow-up"
          fields={FOLLOW_UP_FIELDS}
          initial={{ channel: "call" }}
          adds
          action={logFollowUp.bind(null, dealRef, latest.id)}
          submitLabel="Save follow-up"
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Link href={href} className={buttonVariants({ variant: "outline" })}>
          Open the deal
        </Link>
        <DealRemarks
          key={deal.id}
          id={deal.id}
          code={deal.code}
          company={deal.company_name}
          openNow={false}
          label="Remarks on this deal"
        />
      </div>
    </div>
  );
}
