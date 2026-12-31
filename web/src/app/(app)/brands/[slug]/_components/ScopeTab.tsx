import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { Card } from "@/components/data/Section";
import { Table, Td, Th } from "@/components/data/Table";
import { buttonVariants } from "@/components/ui/button";
import type { Me } from "@/lib/auth/me";
import type { AppRole } from "@/lib/enums";
import { isTop } from "@/lib/top";
import { type Branch, BRANCHES } from "@/lib/units";
import { Panel } from "../../_components/BrandParts";
import { BranchDot } from "../../_components/OverviewBlocks";
import { isInternal } from "../../_lib/brand";
import type { BrandRecord, ServiceLine } from "../../_lib/brand-data";
import { DeliverablesSection } from "./Deliverables";
import { loadDeliverables } from "./DeliverablesData";
import {
  type DeliverableRow,
  deliveredText,
  lineStatus,
  qty,
} from "./DeliverablesModel";
import { loadDealCode, loadScope, type ScopeLine } from "./ScopeData";

/** Who writes the SOW of a deal and can open deals (docs/04 §3); the policies decide. */
const writesSow = (role: AppRole) => isTop(role) || role === "account_manager";

/**
 * Services and scope (prototype P:763): what the brand bought and what the
 * signed SOW says about it, then this month's lines with their details and
 * the months before.
 */
export async function ScopeTab({
  me,
  brand,
  services,
  lineParam,
}: {
  me: Me;
  brand: BrandRecord;
  /** The services of the live contracts; null: could not be loaded. */
  services: ServiceLine[] | null;
  /** ?line=<SOW line id> (P2-T04). */
  lineParam?: string;
}) {
  const load = await loadDeliverables(brand.id);
  const [lines, deal] = await Promise.all([
    load.state === "no_access" ? null : loadScope(brand.id),
    writesSow(me.role) ? loadDealCode(brand.id) : null,
  ]);
  return (
    <>
      {/* Without the right to read the SOW, the section below says so. */}
      {load.state === "no_access" ? null : (
        <Panel
          id="brand-scope"
          title="What was agreed"
          lede={`What ${brand.name} bought and the deliverables agreed for each service, from the SOW the client signed. Delivery teams work to it.`}
        >
          {lines === null ? (
            <ErrorState description="The agreed scope could not be loaded. Try again in a moment." />
          ) : lines.length + (services?.length ?? 0) === 0 ? (
            <Card>
              <p className="text-sm">
                {services === null
                  ? "The services could not be loaded, and no signed SOW line is recorded."
                  : isInternal(brand.kind)
                    ? "This is Kiganto's own brand, so there is no contract and no SOW."
                    : "No service and no signed SOW is recorded yet."}
              </p>
            </Card>
          ) : (
            <ScopeTable
              lines={lines}
              services={services ?? []}
              month={load.state === "ok" ? load.current : null}
              record={
                !writesSow(me.role)
                  ? null
                  : deal
                    ? `/sales/${encodeURIComponent(deal)}#sow`
                    : isTop(me.role)
                      ? "/admin/imports"
                      : null
              }
            />
          )}
          {services === null && lines !== null && lines.length > 0 ? (
            <p role="alert" className="text-status-critical text-sm">
              Data incomplete: the services of the contracts could not be
              loaded, so a service without an agreed scope is not named here.
            </p>
          ) : null}
        </Panel>
      )}
      <DeliverablesSection brand={brand} lineParam={lineParam} />
    </>
  );
}

interface ScopeRow {
  key: string;
  branch: string | null;
  service: string;
  /** null: a service of the contract without a line. */
  line: ScopeLine | null;
}

/** The lines in the order of the branches; a service of the contract without one is a row too. */
export function scopeRows(
  lines: readonly ScopeLine[],
  services: readonly ServiceLine[],
): ScopeRow[] {
  const place = (branch: string | null) => {
    const at = BRANCHES.findIndex((one) => one.code === branch);
    return at < 0 ? BRANCHES.length : at;
  };
  return [
    ...lines.map((line) => ({
      key: line.id,
      branch: line.branch,
      service: line.service?.name ?? "No service named",
      line,
    })),
    ...services
      .filter((s) => !lines.some((line) => line.service?.code === s.code))
      .map((s) => ({
        key: s.code,
        branch: s.unit,
        service: s.name,
        line: null,
      })),
  ].sort(
    (a, b) =>
      place(a.branch) - place(b.branch) || a.service.localeCompare(b.service),
  );
}

function agreed(line: ScopeLine): string {
  if (line.quantity_per_month === null)
    return `${line.deliverable}, no quantity named`;
  return `${line.deliverable}: ${qty(line.quantity_per_month)}${line.unit ? ` ${line.unit}` : ""}`;
}

export function ScopeTable({
  lines,
  services,
  month,
  record,
}: {
  lines: readonly ScopeLine[];
  services: readonly ServiceLine[];
  /** This month's rows; null: could not be loaded. */
  month: readonly DeliverableRow[] | null;
  /** Where a missing scope is recorded; null for who may not. */
  record: string | null;
}) {
  const rows = scopeRows(lines, services);
  const missing = rows.some((row) => row.line === null);
  const offers = missing && record !== null;
  const branchName = (code: string | null) =>
    BRANCHES.find((one) => one.code === code)?.name ?? "Other";
  return (
    <>
      <Table label="Services and their agreed scope" stack>
        <thead>
          <tr>
            <Th>Unit</Th>
            <Th>Service</Th>
            <Th>Agreed scope, per month</Th>
            <Th>Delivered by</Th>
            <Th>This month</Th>
            {offers ? <Th>Change</Th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, branch, service, line }) => {
            const now = month?.find((row) => row.sow_item_id === line?.id);
            return (
              <tr key={key} data-scope={line ? "recorded" : "missing"}>
                <Td l="Unit" className="whitespace-nowrap">
                  {BRANCHES.some((one) => one.code === branch) ? (
                    <BranchDot branch={branch as Branch} />
                  ) : null}
                  {branchName(branch)}
                </Td>
                <Td l="Service" className="font-medium">
                  {service}
                </Td>
                <Td l="Agreed scope, per month">
                  {line ? (
                    agreed(line)
                  ) : (
                    <span className="text-status-critical font-medium">
                      Not recorded
                    </span>
                  )}
                </Td>
                <Td l="Delivered by">
                  {line
                    ? [line.department ?? "No team named", line.lead]
                        .filter(Boolean)
                        .join(" · ")
                    : "Not recorded"}
                </Td>
                <Td l="This month">
                  {!line
                    ? "Not planned"
                    : month === null
                      ? "Could not be loaded"
                      : now
                        ? `${deliveredText(now)}${lineStatus(now, true)?.tone === "attention" ? ", behind" : ""}`
                        : "Not planned this month"}
                </Td>
                {offers ? (
                  <Td l="Change">
                    {line ? null : (
                      <Link
                        href={record}
                        aria-label={`Record scope of ${service}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        Record scope
                      </Link>
                    )}
                  </Td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </Table>
      {missing ? (
        <p className="text-muted-foreground text-[13px]">
          {record?.startsWith("/sales/")
            ? "The scope is written in the SOW of the brand's deal and counts once the client has signed it."
            : "The scope is written in the SOW of the brand's deal. For a client from before the panel, the Business Head or the Founder loads what was signed, under Imports."}
        </p>
      ) : null}
    </>
  );
}
