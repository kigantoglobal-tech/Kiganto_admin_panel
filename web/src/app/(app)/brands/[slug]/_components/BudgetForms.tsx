"use client";

import { Plus, X } from "lucide-react";
import { startTransition, useRef, useState } from "react";
import {
  Field,
  FormMessage,
  INPUT,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import { formatRupees, parseRupees, toRupeesString } from "@/lib/format";
import { keepTyped } from "@/lib/keep-typed";
import type { BrandFormState } from "../../actions";
import {
  type Filled,
  FilledNotice,
  SaveFilled,
  useAnnouncedAction,
  useFilled,
  useFilledAction,
} from "../../_components/Filled";
import { approveBudgetPlan, saveBudgetPlan } from "./BudgetActions";
import {
  type BudgetPlan,
  MAX_CHANNELS,
  parseShare,
  shareText,
  splitAmounts,
  WHOLE,
} from "./BudgetModel";

interface Row {
  key: string;
  channel: string;
  share: string;
  reason: string;
}

const START: Row[] = ["Meta", "Google"].map((channel, i) => ({
  key: `start${i}`,
  channel,
  share: "",
  reason: "",
}));

/** Adds a plan, or changes one. Changing an approved plan makes it a draft again (the database does it). */
export function PlanForm({
  brandId,
  plan,
  startMonth = "",
}: {
  brandId: string;
  plan?: BudgetPlan;
  /** The month a new plan starts with, "2027-01"; empty for none. */
  startMonth?: string;
}) {
  const filled = useFilled<Partial<BudgetPlan>>(plan ?? {}, "updated_at");
  return (
    <PlanFields
      key={filled.round}
      brandId={brandId}
      filled={filled}
      startMonth={startMonth}
    />
  );
}

function PlanFields({
  brandId,
  filled,
  startMonth,
}: {
  brandId: string;
  filled: Filled<Partial<BudgetPlan>>;
  startMonth: string;
}) {
  const plan = filled.start;
  const id = plan.id ?? "new";
  /**
   * The month starts with a value, so the browser keeps it: a month typed
   * before the page was ready would go back to that value without a word, and
   * the plan would be saved for another month. Counts the plans added here.
   */
  const [added, setAdded] = useState(0);
  const [total, setTotal] = useState(
    plan.total === undefined ? "" : toRupeesString(plan.total),
  );
  const [rows, setRows] = useState<Row[]>(
    () =>
      plan.splits?.map((s, i) => ({
        key: `stored${i}`,
        channel: s.channel,
        share: String(s.share_pct),
        reason: s.reason,
      })) ?? START,
  );
  const made = useRef(0);
  const addButton = useRef<HTMLButtonElement>(null);
  const save = async (previous: BrandFormState, data: FormData) => {
    const next = await keepTyped(saveBudgetPlan, "harmless")(previous, data);
    if (next.saved && !plan.id)
      startTransition(() => {
        // Ready for the next month.
        setAdded((n) => n + 1);
        setTotal("");
        setRows(START);
      });
    return next;
  };
  const [state, action, pending] = useFilledAction(save, filled);
  const f = state.fields ?? {};

  const shares = rows.map((row) => parseShare(row.share));
  const sum = shares.reduce<number>((all, share) => all + (share ?? 0), 0);
  const paise = parseRupees(total);
  const amounts =
    sum === WHOLE && shares.every((s) => s !== null) && paise && paise > 0
      ? splitAmounts(paise, shares as number[])
      : null;
  const change = (key: string, part: Partial<Row>) =>
    setRows((all) =>
      all.map((row) => (row.key === key ? { ...row, ...part } : row)),
    );
  return (
    <form
      // Not `action`: React would reset the fields after a save.
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      aria-label={plan.id ? "Change the plan" : "Add a plan"}
      className="flex max-w-xl flex-col gap-4"
    >
      <input type="hidden" name="brand_id" value={brandId} />
      {plan.id ? (
        <>
          <input type="hidden" name="id" value={plan.id} />
          <input type="hidden" name="seen" value={plan.updated_at} />
        </>
      ) : null}
      <Field
        id={`plan-${id}-month`}
        label="Month"
        hint="Year and month, for example 2027-01."
        error={f.month}
      >
        <input
          id={`plan-${id}-month`}
          type="month"
          name="month"
          required
          key={added}
          defaultValue={
            added > 0 ? "" : (plan.month?.slice(0, 7) ?? startMonth)
          }
          className={INPUT}
        />
      </Field>
      <Field
        id={`plan-${id}-total`}
        label="Budget for the month (₹)"
        error={f.total}
      >
        <input
          id={`plan-${id}-total`}
          name="total"
          inputMode="decimal"
          autoComplete="off"
          required
          value={total}
          onChange={(event) => setTotal(event.target.value)}
          className={INPUT}
        />
      </Field>
      {rows.map((row, index) => (
        <fieldset
          key={row.key}
          className="flex flex-col gap-3 rounded-lg border p-3"
        >
          <legend className="px-1 text-sm font-medium">
            Channel {index + 1}
          </legend>
          <input type="hidden" name="row" value={row.key} />
          <Field
            id={`plan-${id}-${row.key}-channel`}
            label="Channel"
            error={f[`channel-${row.key}`]}
          >
            <input
              id={`plan-${id}-${row.key}-channel`}
              name="channel"
              maxLength={100}
              autoComplete="off"
              value={row.channel}
              onChange={(event) =>
                change(row.key, { channel: event.target.value })
              }
              className={INPUT}
            />
          </Field>
          <Field
            id={`plan-${id}-${row.key}-share`}
            label="Share (%)"
            hint={
              amounts
                ? `${formatRupees(amounts[index])} for the month`
                : undefined
            }
            error={f[`share-${row.key}`]}
          >
            <input
              id={`plan-${id}-${row.key}-share`}
              name="share"
              inputMode="decimal"
              autoComplete="off"
              value={row.share}
              onChange={(event) =>
                change(row.key, { share: event.target.value })
              }
              className={INPUT}
            />
          </Field>
          <Field
            id={`plan-${id}-${row.key}-reason`}
            label="Why this share"
            error={f[`reason-${row.key}`]}
          >
            <textarea
              id={`plan-${id}-${row.key}-reason`}
              name="reason"
              rows={2}
              maxLength={1000}
              value={row.reason}
              onChange={(event) =>
                change(row.key, { reason: event.target.value })
              }
              className={INPUT}
            />
          </Field>
          {rows.length > 1 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-fit"
              aria-label={`Remove channel ${index + 1}${row.channel ? `, ${row.channel}` : ""}`}
              onClick={() => {
                setRows((all) => all.filter((one) => one.key !== row.key));
                addButton.current?.focus(); // this button is gone
              }}
            >
              <X aria-hidden="true" />
              Remove
            </Button>
          ) : null}
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          ref={addButton}
          type="button"
          variant="outline"
          size="sm"
          // Not disabled at the limit: it takes the focus of a removed row.
          onClick={() => {
            made.current += 1;
            const key = `made${made.current}`;
            setRows((all) =>
              all.length < MAX_CHANNELS
                ? [...all, { key, channel: "", share: "", reason: "" }]
                : all,
            );
          }}
        >
          <Plus aria-hidden="true" />
          Add a channel
        </Button>
        <p role="status" className="text-sm" data-share-sum={sum}>
          The shares add up to {shareText(sum)}%.
          {sum === WHOLE ? "" : " They must make 100%."}
        </p>
      </div>
      <p className="text-muted-foreground text-sm">
        The Ads pages read the channels named Meta or Google (or Meta ads,
        Google ads) as the budget of the ad accounts there. Under any other name
        a share is only in this plan.
      </p>
      {f.shares ? (
        <p role="alert" className="text-status-critical text-sm">
          {f.shares}
        </p>
      ) : null}
      {plan.id ? (
        <p className="text-muted-foreground text-sm">
          If this plan is approved, a change makes it a draft again and it needs
          a new approval.
        </p>
      ) : null}
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <SaveFilled
        filled={filled}
        pending={pending}
        label={plan.id ? "Save plan" : "Add plan"}
      />
    </form>
  );
}

/**
 * Approves the plan above it. The version is the one the person first saw
 * here: when the page brings a newer plan, they are told, and say that they
 * have read it before they can approve it.
 */
export function ApprovePlanForm({
  id,
  month,
  version,
}: {
  id: string;
  month: string;
  version: string;
}) {
  const [seen, setSeen] = useState(version);
  const [state, action, pending] = useAnnouncedAction(
    approveBudgetPlan,
    `The plan for ${month} is approved.`,
  );
  if (version !== seen)
    return (
      <div className="flex flex-col items-start gap-2" data-plan-changed="">
        <p role="status">
          The plan for {month} changed while this page was open. Read it again
          before you approve it.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setSeen(version)}
        >
          I have read the changed plan
        </Button>
      </div>
    );
  return (
    <form
      action={action}
      aria-label={`Approve the plan for ${month}`}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="seen" value={seen} />
      {/* A refusal is about the version it was given for. */}
      {state.values?.seen === seen ? <FormMessage state={state} /> : null}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : `Approve the plan for ${month}`}
        </Button>
      </div>
    </form>
  );
}
