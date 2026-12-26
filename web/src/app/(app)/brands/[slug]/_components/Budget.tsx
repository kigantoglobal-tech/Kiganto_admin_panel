import { Wallet } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatDate, formatDateTime, formatRupees } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Disclosure } from "../../_components/BrandForms";
import { Panel } from "../../_components/BrandParts";
import { type BudgetLoad, loadBudget, PLAN_LIMIT } from "./BudgetData";
import { ApprovePlanForm, PlanForm } from "./BudgetForms";
import { type BudgetPlan, monthName } from "./BudgetModel";

interface Brand {
  id: string;
  slug: string;
  name: string;
}

/**
 * The Budget plan tab (P3-T10, docs/02 F23): for each month, how the brand's
 * advertising budget is split across channels, with the reason for each
 * share, and who approved it. A changed plan is a draft again.
 */
export async function BudgetTab({ brand }: { brand: Brand }) {
  const load = await loadBudget(brand.id);
  if (load === null)
    return (
      <ErrorState description="The budget plans could not be loaded. Try again in a moment." />
    );
  const { plans, thisMonth, mayEdit } = load;
  const planned = plans.some((p) => p.month === thisMonth);
  return (
    <Panel id="brand-budget" title="Budget plan" announces={load.mayApprove}>
      <p className="text-muted-foreground max-w-2xl text-sm">
        How the advertising budget of {brand.name} is split across channels each
        month, with the reason for each share. The Account Manager or the
        Digital Marketing Head approves a plan; a change needs a new approval.
      </p>
      {plans.length === 0 ? (
        <EmptyState title="No budget plan yet" headingLevel={3} icon={Wallet}>
          {mayEdit
            ? "Add the first month below."
            : "Plans appear here when the brand's Account Manager or Team Lead adds one."}
        </EmptyState>
      ) : (
        <>
          {planned ? null : (
            <p className="text-sm" data-month-missing="">
              There is no plan for {monthName(thisMonth)} yet.
            </p>
          )}
          <ul aria-label="Budget plans" className="flex flex-col gap-4">
            {plans.map((plan) => (
              <PlanItem key={plan.id} brand={brand} plan={plan} load={load} />
            ))}
          </ul>
        </>
      )}
      {load.cut ? (
        <p className="text-muted-foreground text-sm">
          Only the newest {PLAN_LIMIT} months are shown.
        </p>
      ) : null}
      {mayEdit ? (
        <Disclosure label="Add a plan">
          <PlanForm
            brandId={brand.id}
            startMonth={planned ? "" : thisMonth.slice(0, 7)}
          />
        </Disclosure>
      ) : null}
    </Panel>
  );
}

const CELL = "px-3 py-2 text-left align-top";

function PlanItem({
  brand,
  plan,
  load,
}: {
  brand: Brand;
  plan: BudgetPlan;
  load: BudgetLoad;
}) {
  const month = monthName(plan.month);
  const approved = plan.status === "approved";
  // Not a remark record type: its remarks sit on the brand, anchored to the plan (docs/03 §1).
  const anchor = `budget_plan:${plan.id}`;
  const label = `Split of ${month}`;
  return (
    <li
      data-budget-plan={plan.status}
      data-remark-anchor={keyId({
        recordType: "brand",
        recordId: brand.id,
        pageKey: null,
        anchor,
      })}
      className="group/badge bg-card flex flex-col gap-3 rounded-xl border p-4 text-sm"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-base font-medium">{month}</h3>
        <span
          className={cn(
            "bg-card inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-xs leading-none font-medium",
            approved
              ? "text-status-ok border-status-ok/40"
              : "text-status-attention border-status-attention/40",
          )}
        >
          {approved ? "Approved" : "Draft"}
        </span>
        <span className="flex-1 font-medium tabular-nums">
          {formatRupees(plan.total)}
        </span>
        <ThreadBadge
          recordType="brand"
          recordId={brand.id}
          anchor={anchor}
          label={`${brand.name} · budget plan: ${month}`}
          startPageKey={`brand:${brand.slug}`}
          goTo={`/brands/${encodeURIComponent(brand.slug)}?tab=budget`}
        />
      </div>
      <div
        role="region"
        aria-label={label}
        tabIndex={0}
        className="focus-visible:ring-ring/50 relative overflow-x-auto rounded-lg border outline-none focus-visible:ring-3"
      >
        <table className="w-full">
          <caption className="sr-only">{label}</caption>
          <thead className="text-muted-foreground text-xs">
            <tr className="border-b">
              <th scope="col" className={CELL}>
                Channel
              </th>
              <th scope="col" className={cn(CELL, "text-right")}>
                Share
              </th>
              <th scope="col" className={cn(CELL, "text-right")}>
                Amount
              </th>
              <th scope="col" className={CELL}>
                Why
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {plan.splits.map((split) => (
              <tr key={split.channel}>
                <th scope="row" className={cn(CELL, "font-medium break-words")}>
                  {split.channel}
                </th>
                <td className={cn(CELL, "text-right tabular-nums")}>
                  {split.share_pct}%
                </td>
                <td className={cn(CELL, "text-right tabular-nums")}>
                  {formatRupees(split.amount_paise)}
                </td>
                <td className={cn(CELL, "min-w-40 break-words")}>
                  {split.reason}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-muted-foreground text-xs">
        Added {formatDate(plan.created_at)}
        {plan.added_by ? ` by ${plan.added_by}` : ""} ·{" "}
        {approved
          ? `Approved ${formatDateTime(plan.approved_at)} by ${plan.approved_by ?? "someone you cannot see"}`
          : `${
              plan.updated_at === plan.created_at
                ? ""
                : `Last changed ${formatDateTime(plan.updated_at)}${plan.changed_by ? ` by ${plan.changed_by}` : ""} · `
            }Not approved`}
      </p>
      {load.mayApprove && !approved ? (
        <ApprovePlanForm id={plan.id} month={month} version={plan.updated_at} />
      ) : null}
      {load.mayEdit ? (
        <Disclosure label={`Change the plan for ${month}`}>
          <PlanForm brandId={brand.id} plan={plan} />
        </Disclosure>
      ) : null}
    </li>
  );
}
