import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { BEHIND_TEXT } from "@/components/threads/behind-text";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { enumLabel } from "@/lib/enums";
import {
  formatDate,
  formatRupees,
  formatRupeesCompact,
  istDateKey,
  MISSING,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { AlertBadge } from "../../tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "../../tasks/_shared/alert-badges";
import type { Names, PipelineRow } from "../_lib/data";
import type { CallOwner } from "../_lib/overview";
import { deedOf, type LatestProposal } from "../_lib/overview-model";
import { daysInStage, daysText, type Show, type Stage } from "../_lib/stages";
import { OpenRow } from "@/components/data/OpenRow";

export interface PipelineProps {
  rows: PipelineRow[];
  names: Names;
  alerts: Map<string, AlertBadgeCount>;
  now: Date;
  show: Show;
  caption: string;
}

export function dealHref(code: string): string {
  return `/sales/${encodeURIComponent(code)}`;
}

/** A person's name; nobody yet and "not visible to you" are told apart (G-10). */
export function personText(
  id: string | null,
  names: Names,
  nobody: string,
): string {
  if (id === null) return nobody;
  return names[id] ?? "Someone you cannot see";
}

function Badges({
  row,
  alerts,
}: {
  row: PipelineRow;
  alerts: Map<string, AlertBadgeCount>;
}) {
  return (
    <span className={BEHIND_TEXT}>
      <ThreadBadge
        recordType="opportunity"
        recordId={row.id}
        label={row.company_name}
        startPageKey="sales"
        goTo={dealHref(row.code)}
        follows
      />
      <AlertBadge label={row.company_name} count={alerts.get(row.id)} />
    </span>
  );
}

function NextAction({ row, now }: { row: PipelineRow; now: Date }) {
  const late =
    row.next_action_due_on !== null && row.next_action_due_on < istDateKey(now);
  return (
    <>
      {row.next_action ?? "No next step yet"}
      {row.next_action_due_on ? (
        <span className={late ? "text-status-critical" : undefined}>
          {" "}
          · {late ? "was due" : "due"}{" "}
          {formatDate(row.next_action_due_on, { now })}
        </span>
      ) : null}
    </>
  );
}

/** Columns that only one view needs: why a deal was lost, or when to follow up. */
function exitColumns(show: Show): "lost" | "nurture" | null {
  return show === "lost" || show === "nurture" ? show : null;
}

/** Who has the C1 and the C2: "C1 Dev S.", red while nobody has taken a planned one. */
function CallOwners({
  dealId,
  calls,
}: {
  dealId: string;
  calls: TableFacts["calls"];
}) {
  if (calls === null) return <>Not loaded</>;
  const own = calls.calls.filter((call) => call.opportunity_id === dealId);
  const lines = (["c1", "c2"] as const).flatMap((kind) => {
    // The latest one counts, when a call was held again.
    const call = own.filter((item) => item.kind === kind).at(-1);
    return call ? [{ kind, owner: call.owner_id }] : [];
  });
  if (lines.length === 0) return <>{MISSING}</>;
  return (
    <>
      {lines.map(({ kind, owner }) => (
        <span
          key={kind}
          className={owner === null ? "text-status-critical block" : "block"}
        >
          {enumLabel("call_kind", kind)}{" "}
          {personText(owner, calls.names, "unclaimed")}
        </span>
      ))}
    </>
  );
}

/** The deed from the latest proposal, and what the lead was expected to bring. */
function Deed({
  row,
  proposals,
}: {
  row: PipelineRow;
  proposals: TableFacts["proposals"];
}) {
  if (proposals === null) return <>Not loaded</>;
  const latest = proposals.get(row.id);
  return (
    <>
      {formatRupeesCompact(latest ? deedOf(latest) : null, {
        missing: "No price yet",
      })}
      {row.expected_monthly_value === null ? null : (
        <span className="text-muted-foreground block text-xs">
          {formatRupeesCompact(row.expected_monthly_value)} expected a month
        </span>
      )}
    </>
  );
}

/** What the table shows of each deal besides its own row. Null: not loaded. */
export interface TableFacts {
  proposals: ReadonlyMap<string, LatestProposal> | null;
  calls: { calls: CallOwner[]; names: Names } | null;
  services: Names;
}

/**
 * Every opportunity (P:1417). A click on a row opens it in its place
 * (`openHref`): what is left to do, the move, the calls and the plan. The
 * deal's code leads to its page.
 */
export function PipelineTable({
  rows,
  names,
  alerts,
  now,
  show,
  caption,
  facts,
  seesPrices,
  openHref,
  opened,
}: PipelineProps & {
  facts: TableFacts;
  seesPrices: boolean;
  /** The address with this deal open; null: with none. */
  openHref: (code: string | null) => string;
  opened: { code: string; content: ReactNode } | null;
}) {
  const exit = exitColumns(show);
  const today = istDateKey(now);
  const heads = [
    "Client",
    "Stage",
    ...(exit === "lost" ? ["Lost at", "Reason"] : []),
    ...(exit === "nurture" ? ["Follow up on"] : []),
    ...(exit ? [] : ["C1 / C2"]),
    ...(exit === "lost" ? [] : ["Next action"]),
    ...(exit ? [] : ["Follow-up"]),
  ];
  return (
    <Table label={caption} stack>
      <thead>
        <tr>
          {heads.map((head) => (
            <Th key={head}>{head}</Th>
          ))}
          <Th num>{seesPrices ? "Deed" : "Expected a month"}</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const isOpen = opened?.code === row.code;
          const late = row.follow_up_on !== null && row.follow_up_on < today;
          const services = (row.services_interested ?? []).map(
            (code) => facts.services[code] ?? code,
          );
          return (
            <Fragment key={row.id}>
              <OpenRow data-deal={row.code}>
                <Td l="Client">
                  <span className="group/badge block">
                    <Link
                      href={openHref(isOpen ? null : row.code)}
                      scroll={false}
                      data-open-row=""
                      aria-expanded={isOpen}
                      className="font-medium wrap-anywhere underline-offset-4 hover:underline"
                    >
                      {row.company_name}
                    </Link>{" "}
                    <span aria-hidden="true">·</span>{" "}
                    <Link
                      href={dealHref(row.code)}
                      className="text-link text-[13px] whitespace-nowrap tabular-nums underline-offset-4 hover:underline"
                    >
                      {row.code}
                    </Link>{" "}
                    <Badges row={row} alerts={alerts} />
                  </span>
                  <span className="text-muted-foreground block text-xs">
                    {services.length > 0
                      ? services.join(", ")
                      : "No service named yet"}{" "}
                    · Lead owner{" "}
                    {personText(row.owner_id, names, "not named yet")} · AM{" "}
                    {personText(row.account_manager_id, names, "not named yet")}
                  </span>
                </Td>
                <Td l="Stage">
                  <StatusChip enumName="opp_stage" value={row.stage} />
                  <span className="text-muted-foreground mt-1 block text-xs">
                    {daysText(daysInStage(row.stage_entered_at, now))}
                  </span>
                </Td>
                {exit === "lost" ? (
                  <>
                    <Td l="Lost at">
                      {row.lost_at_stage
                        ? enumLabel("opp_stage", row.lost_at_stage)
                        : MISSING}
                    </Td>
                    <Td l="Reason" className="max-w-md">
                      {row.lost_reason ?? "No reason recorded"}
                    </Td>
                  </>
                ) : null}
                {exit === "nurture" ? (
                  <Td l="Follow up on">
                    {formatDate(row.nurture_until, {
                      now,
                      missing: "No date yet",
                    })}
                  </Td>
                ) : null}
                {exit ? null : (
                  <Td l="C1 / C2" className="text-[13px]">
                    <CallOwners dealId={row.id} calls={facts.calls} />
                  </Td>
                )}
                {exit === "lost" ? null : (
                  <Td l="Next action" className="max-w-md">
                    <NextAction row={row} now={now} />
                  </Td>
                )}
                {exit ? null : (
                  <Td
                    l="Follow-up"
                    className={cn(
                      "whitespace-nowrap",
                      late && "text-status-critical",
                    )}
                  >
                    {formatDate(row.follow_up_on, {
                      now,
                      missing: "Not set yet",
                    })}
                    {late ? ", late" : ""}
                  </Td>
                )}
                <Td l={seesPrices ? "Deed" : "Expected a month"} num>
                  {seesPrices ? (
                    <Deed row={row} proposals={facts.proposals} />
                  ) : (
                    formatRupees(row.expected_monthly_value, {
                      missing: "Not known yet",
                    })
                  )}
                </Td>
              </OpenRow>
              {isOpen ? (
                <tr>
                  <td colSpan={heads.length + 1}>{opened.content}</td>
                </tr>
              ) : null}
            </Fragment>
          );
        })}
      </tbody>
    </Table>
  );
}

/** One column per stage, longest in the stage first. */
export function PipelineBoard({
  rows,
  names,
  alerts,
  now,
  stages,
  caption,
}: Omit<PipelineProps, "show"> & { stages: readonly Stage[] }) {
  return (
    <ScrollRegion label={caption} className="flex gap-3 pb-2">
      {stages.map((stage) => {
        const cards = rows.filter((row) => row.stage === stage);
        const label = enumLabel("opp_stage", stage);
        return (
          <section
            key={stage}
            aria-label={`${label}, ${cards.length}`}
            data-stage={stage}
            className="bg-muted/30 flex w-60 shrink-0 flex-col gap-2 rounded-xl p-2"
          >
            <h3 className="text-muted-foreground px-1 text-xs font-semibold">
              {label} <span className="tabular-nums">{cards.length}</span>
            </h3>
            {cards.length === 0 ? (
              <p className="text-muted-foreground px-1 text-xs">
                No deals here.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cards.map((row) => (
                  <li
                    key={row.id}
                    data-deal={row.code}
                    className="group/badge bg-card flex flex-col gap-1 rounded-lg border p-2 text-[13px]"
                  >
                    <Link
                      href={dealHref(row.code)}
                      className="font-medium wrap-anywhere underline-offset-4 hover:underline"
                    >
                      {row.company_name}
                    </Link>
                    <span className="flex flex-wrap items-center gap-1 text-xs">
                      {daysText(daysInStage(row.stage_entered_at, now))}
                      <Badges row={row} alerts={alerts} />
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {personText(
                        row.account_manager_id ?? row.owner_id,
                        names,
                        "No owner yet",
                      )}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      <NextAction row={row} now={now} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </ScrollRegion>
  );
}
