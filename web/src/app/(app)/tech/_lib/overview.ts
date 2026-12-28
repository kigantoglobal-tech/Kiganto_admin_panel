import { daysBetween } from "@/app/(app)/decisions/_lib/days";
import { formatRupeesCompact, istDateKey } from "@/lib/format";
import type { ProjectStatus } from "./model";
import { projectSteps } from "./model";

/**
 * The projects of a branch as /ai and /tech show them (P:1399-1402): what
 * waits for its approval first, the numbers above the list and the one step
 * forward that a row offers. Pure.
 */

interface Standing {
  status: ProjectStatus;
  approved_at: string | null;
}

/** Waiting for its internal approval; an approved proposal waits to be sent, not for this. */
export function waitsForApproval(row: Standing): boolean {
  return row.status === "awaiting_approval" && row.approved_at === null;
}

/** From here on a wait is red (P:1402). The alert engine has its own days, in its settings. */
export const LATE_AFTER_DAYS = 5;

/** Whole days in India since the approval was asked for; null when that is not recorded. */
export function daysWaited(since: string | null, today: string): number | null {
  return since === null
    ? null
    : Math.max(0, daysBetween(istDateKey(since), today));
}

/** What waits for an approval first, the longest wait on top; the others stay in the order they came in. */
export function waitingFirst<
  T extends Standing & { waiting_since: string | null },
>(rows: readonly T[]): T[] {
  return [
    ...rows
      .filter(waitsForApproval)
      .sort((a, b) =>
        (a.waiting_since ?? "9").localeCompare(b.waiting_since ?? "9"),
      ),
    ...rows.filter((row) => !waitsForApproval(row)),
  ];
}

const FORWARD: Partial<Record<ProjectStatus, ProjectStatus>> = {
  awaiting_approval: "proposal_sent",
  proposal_sent: "planning",
  planning: "build",
  build: "uat",
  uat: "live",
};

/**
 * The one step forward a row offers. None for a proposal without its approval
 * (that asks for an approver, on the project's page), nor once it is live.
 */
export function nextProjectStep(
  row: Standing & { needs_approval: boolean | null },
): ProjectStatus | null {
  const next = FORWARD[row.status];
  return next &&
    projectSteps(
      row.status,
      row.approved_at !== null,
      row.needs_approval === true,
    ).includes(next)
    ? next
    : null;
}

/** Filter of the figure "In build or UAT": the two steps together, beside the steps themselves. */
export const MAKING = "making";
export function isMaking(status: ProjectStatus): boolean {
  return status === "build" || status === "uat";
}

/** Project id to value in paise; a project that is not in it has a value the reader may not see. */
export type Values = ReadonlyMap<string, number | null>;

/**
 * What the live projects are worth together. Only what is known is added up;
 * the note says how many are left out and why (G-10).
 */
export function liveValue(
  rows: readonly { id: string; status: ProjectStatus }[],
  values: Values,
): { value?: string; words?: string; note?: string } {
  const live = rows.filter((row) => row.status === "live");
  if (live.length === 0) return { words: "None live" };
  const seen = live.filter((row) => values.has(row.id));
  const known = seen.flatMap((row) => values.get(row.id) ?? []);
  const hidden = live.length - seen.length;
  const missing = seen.length - known.length;
  if (known.length === 0)
    return { words: seen.length === 0 ? "Not shown" : "No value recorded" };
  const left = [
    missing ? `${missing} without a value` : "",
    hidden ? `${hidden} not shown to you` : "",
  ].filter(Boolean);
  return {
    value: formatRupeesCompact(known.reduce((sum, value) => sum + value, 0)),
    note: left.join(", ") || undefined,
  };
}

/** What an approval is for: what the approver's page shows of the proposal. */
export interface Proposal {
  name: string;
  kind: string;
  brand_id: string | null;
  description: string | null;
  proposal_version: number;
}

/**
 * The row and the proposal are read one after the other. If it changed in
 * between, the window would show the one and approve the other.
 */
export function sameProposal(
  row: Pick<Proposal, "name" | "kind" | "brand_id">,
  proposal: Proposal | undefined,
): proposal is Proposal {
  return (
    proposal !== undefined &&
    row.name === proposal.name &&
    row.kind === proposal.kind &&
    row.brand_id === proposal.brand_id
  );
}

/**
 * The database compares this with the project under a lock
 * (decide_project_proposal); the version also moves with the value, which not
 * every approver may read (docs/04 §6).
 */
export function shownProposal(proposal: Proposal): string {
  const { name, kind, brand_id, description, proposal_version } = proposal;
  return JSON.stringify({
    name,
    kind,
    brand_id,
    description,
    proposal_version,
  });
}
