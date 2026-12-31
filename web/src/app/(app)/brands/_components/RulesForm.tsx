"use client";

import { useRouter } from "next/navigation";
import { startTransition, useActionState } from "react";
import { Field } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { answerOr } from "@/lib/keep-typed";
import { parseRupees, toRupeesString } from "@/lib/format";
import { cn } from "@/lib/utils";
import { saveSetting, type SettingState } from "../../admin/settings/actions";
import type { Json } from "../../admin/settings/_lib/settings";
import { DEED, MONTHLY, readRules } from "../_lib/list-model";
import { type Filled, FilledNotice, SaveFilled, useFilled } from "./Filled";

interface Row {
  /** The stored value as JSON text: what the fields were filled from, and its own version. */
  value: string;
}

/** Both amounts in rupees. The save compares the value the fields were filled from (saveSetting). */
export function RulesForm({ value }: { value: string }) {
  const filled = useFilled<Row>({ value }, "value");
  return <Fields key={filled.round} filled={filled} />;
}

function Fields({ filled }: { filled: Filled<Row> }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<SettingState, FormData>(
    async (_, data) => {
      const values = {
        [MONTHLY]: String(data.get(MONTHLY) ?? ""),
        [DEED]: String(data.get(DEED) ?? ""),
      };
      const monthly = parseRupees(values[MONTHLY]);
      const deed = parseRupees(values[DEED]);
      const wrong = "Enter an amount in rupees, 0 or more.";
      const fields: Record<string, string> = {};
      if (monthly === null || monthly < 0) fields[MONTHLY] = wrong;
      if (deed === null || deed < 0) fields[DEED] = wrong;
      if (Object.keys(fields).length > 0) return { fields, values };
      const seen = JSON.parse(filled.start.value) as Record<string, Json>;
      const answer = await answerOr<SettingState>(
        saveSetting({
          key: "billing_rules",
          value: { ...seen, [MONTHLY]: monthly, [DEED]: deed },
          seen,
          confirmed: false,
        }),
        (error) => ({ error }),
        "harmless",
      );
      if (!answer.saved) return { ...answer, values };
      const stored = answer.stored as Partial<Row> | undefined;
      startTransition(() => {
        if (stored) filled.stored(stored);
        // The matrix and the marks on this page follow the new amounts.
        router.refresh();
      });
      return answer;
    },
    {},
  );
  const rules = readRules(JSON.parse(filled.start.value) as Json);
  const start = (paise: number | null | undefined) =>
    paise === null || paise === undefined ? "" : toRupeesString(paise);
  const { values = {}, fields = {} } = state;
  return (
    <form
      action={action}
      aria-label="Change the billing rules"
      noValidate
      className="flex flex-col gap-3.5"
    >
      <Field
        id="rule-monthly"
        label="Minimum for each branch, a month (₹)"
        error={fields[MONTHLY]}
      >
        <input
          id="rule-monthly"
          name={MONTHLY}
          inputMode="decimal"
          required
          defaultValue={values[MONTHLY] ?? start(rules?.monthly)}
          className={cn(INPUT, "w-full")}
        />
      </Field>
      <Field
        id="rule-deed"
        label="Minimum for a sales deed (₹)"
        error={fields[DEED]}
      >
        <input
          id="rule-deed"
          name={DEED}
          inputMode="decimal"
          required
          defaultValue={values[DEED] ?? start(rules?.deed)}
          className={cn(INPUT, "w-full")}
        />
      </Field>
      {state.error ? (
        <p role="alert" className="text-status-critical text-sm">
          {state.error}
        </p>
      ) : null}
      {state.saved ? (
        <p role="status" className="text-status-ok text-sm">
          Saved.
        </p>
      ) : null}
      <FilledNotice filled={filled} state={state} />
      <SaveFilled filled={filled} pending={pending} label="Save rules" />
    </form>
  );
}
