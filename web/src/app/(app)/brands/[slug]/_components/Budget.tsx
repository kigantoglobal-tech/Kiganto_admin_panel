import { Bar } from "@/components/data/Bar";
import { Chip } from "@/components/data/Chip";
import { Cols } from "@/components/data/Cols";
import { Wallet } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FormCard } from "@/components/data/FormCard";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { Card } from "@/components/data/Section";
import { HeldForm } from "@/components/forms/HeldForm";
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
 * share, and who approved it: this month with its form beside it, the others
 * below. A changed plan is a draft again. No shares are suggested: nobody has
 * decided any (look-pages.md, question 1).
 */
export async function BudgetTab({ brand }: { brand: Brand }) {
  const load = await loadBudget(brand.id);
  if (load === null)
    return (
      <ErrorState description="The budget plans could not be loaded. Try again in a moment." />
    );
  const { plans, thisMonth, mayEdit } = load;
  const now = plans.find((plan) => plan.month === thisMonth);
  const others = plans.filter((plan) => plan !== now);
  const month = monthName(thisMonth);
  return (
    <Panel
      id="brand-budget"
      title={now ? `Budget plan, ${month}` : "Budget plan"}
      announces
      lede={`How the advertising budget of ${brand.name} is split across channels each month, with the reason for each share. The Account Manager or the Digital Marketing Head approves a plan; a change needs a new approval.`}
    >
      <Cols
        main={
          now ? (
            <ul aria-label={`Budget plan of ${month}`}>
              <PlanItem brand={brand} plan={now} load={load} />
            </ul>
          ) : plans.length === 0 ? (
            <EmptyState
              title="No budget plan yet"
              headingLevel={3}
              icon={Wallet}
            >
              {mayEdit
                ? "Add the first month here."
                : "Plans appear here when the brand's Account Manager or Team Lead adds one."}
            </EmptyState>
          ) : (
            <Card>
              <p className="text-sm" data-month-missing="">
                There is no plan for {month} yet.
              </p>
            </Card>
          )
        }
        side={
          !mayEdit ? null : (
            <HeldForm
              form={now?.id ?? "add"}
              news={`There is a plan for ${month} now.`}
            >
              {now ? (
                <FormCard title={`Change the plan for ${month}`}>
                  <PlanForm key={now.id} brandId={brand.id} plan={now} />
                </FormCard>
              ) : (
                <FormCard title="Add a plan">
                  <PlanForm
                    brandId={brand.id}
                    startMonth={thisMonth.slice(0, 7)}
                  />
                </FormCard>
              )}
            </HeldForm>
          )
        }
      />
      {others.length > 0 ? (
        <>
          <h3 className="pt-3 text-base font-semibold">Other months</h3>
          <ul aria-label="Budget plans" className="flex flex-col gap-4">
            {others.map((plan) => (
              <PlanItem
                key={plan.id}
                brand={brand}
                plan={plan}
                load={load}
                changes
              />
            ))}
          </ul>
        </>
      ) : null}
      {load.cut ? (
        <p className="text-muted-foreground text-sm">
          Only the newest {PLAN_LIMIT} months are shown.
        </p>
      ) : null}
      {mayEdit && now ? (
        <Disclosure label="Add a plan">
          <PlanForm brandId={brand.id} startMonth="" />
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
  changes = false,
}: {
  brand: Brand;
  plan: BudgetPlan;
  load: BudgetLoad;
  /** Its form opens in place; this month's stands beside the plan. */
  changes?: boolean;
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
        <Chip tone={approved ? "ok" : "attention"}>
          {approved ? "Approved" : "Draft"}
        </Chip>
        <span className="flex-1 basis-56 font-medium tabular-nums">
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
      <ScrollRegion label={label} className="rounded-lg border">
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
                  <Bar
                    percent={split.share_pct}
                    className="mt-1 ml-auto w-20"
                  />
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
      </ScrollRegion>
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
      {changes && load.mayEdit ? (
        <Disclosure label={`Change the plan for ${month}`}>
          <PlanForm brandId={brand.id} plan={plan} />
        </Disclosure>
      ) : null}
    </li>
  );
}
