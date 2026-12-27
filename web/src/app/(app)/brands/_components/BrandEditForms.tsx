"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { ENUM_VALUES, enumLabel } from "@/lib/enums";
import { keepTyped } from "@/lib/keep-typed";
import {
  type BrandFormState,
  createBrand,
  saveBrand,
  setContactArchived,
  setLinkArchived,
} from "../actions";
import type { BrandRecord } from "../_lib/brand-data";
import {
  type Filled,
  FilledNotice,
  SaveFilled,
  useAnnouncedAction,
  useFilled,
  useFilledAction,
} from "./Filled";

/**
 * The forms of P2-T10: add a brand, edit it, and archive or bring back its
 * contacts and links. The database decides who may (G-04) and holds the
 * rules; what is offered here only follows them.
 */

function Submit({ pending, label }: { pending: boolean; label: string }) {
  return (
    <div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving" : label}
      </Button>
    </div>
  );
}

const FORM = "flex max-w-xl flex-col gap-4";

/** The fields both brand forms share. `v` holds what was typed in a refused save. */
function BrandFields({
  prefix,
  state,
  brand,
  managers,
}: {
  prefix: string;
  state: BrandFormState;
  brand?: BrandRecord;
  /** null: this person does not set the Account Manager. */
  managers: Option[] | null;
}) {
  const v = state.values;
  const f = state.fields ?? {};
  const current = brand?.account_manager_id;
  return (
    <>
      <Field id={`${prefix}-name`} label="Brand name" error={f.name}>
        <input
          id={`${prefix}-name`}
          name="name"
          required
          maxLength={200}
          autoComplete="off"
          defaultValue={v?.name ?? brand?.name ?? ""}
          className={INPUT}
        />
      </Field>
      {managers ? (
        <Field
          id={`${prefix}-manager`}
          label="Account Manager"
          hint={
            brand
              ? "The new Account Manager can open the brand at once. The one before them no longer can, unless they are listed under People on this brand."
              : undefined
          }
          error={f.account_manager_id}
        >
          <FormSelect
            id={`${prefix}-manager`}
            name="account_manager_id"
            required
            defaultValue={v?.account_manager_id ?? current ?? ""}
            className={INPUT}
          >
            <option value="">Choose an Account Manager</option>
            {current && !managers.some((m) => m.id === current) ? (
              <option value={current}>
                {brand.manager ?? "Someone you cannot see"} (no longer an
                Account Manager here)
              </option>
            ) : null}
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </FormSelect>
        </Field>
      ) : null}
      <Field
        id={`${prefix}-since`}
        label="Client since (optional)"
        hint="The day the first contract started."
        error={f.client_since}
      >
        <input
          id={`${prefix}-since`}
          type="date"
          name="client_since"
          defaultValue={v?.client_since ?? brand?.client_since ?? ""}
          className={INPUT}
        />
      </Field>
      <Field
        id={`${prefix}-notes`}
        label="Read first (optional)"
        hint="What a new team member should know. Everyone who can open the brand reads this. Never a password."
        error={f.notes}
      >
        <textarea
          id={`${prefix}-notes`}
          name="notes"
          rows={4}
          maxLength={10000}
          defaultValue={v?.notes ?? brand?.notes ?? ""}
          className={INPUT}
        />
      </Field>
    </>
  );
}

/** Adds a brand (Founder, Business Head, Head of Sales). The database makes its address from the name. */
export function NewBrandForm({ managers }: { managers: Option[] }) {
  const [state, action, pending] = useActionState<BrandFormState, FormData>(
    keepTyped(createBrand),
    {},
  );
  return (
    <form action={action} aria-label="Add a brand" className={FORM}>
      <BrandFields prefix="brand-new" state={state} managers={managers} />
      <Field
        id="brand-new-kind"
        label="Kind"
        hint="An internal brand is Kiganto's own. It is never billed."
        error={state.fields?.kind}
      >
        <FormSelect
          id="brand-new-kind"
          name="kind"
          defaultValue={state.values?.kind ?? "client"}
          className={INPUT}
        >
          <option value="client">Client</option>
          <option value="internal">Internal</option>
        </FormSelect>
      </Field>
      {state.created ? (
        <p role="status" className="text-status-ok text-sm">
          Added.{" "}
          <Link
            href={`/brands/${encodeURIComponent(state.created.slug)}`}
            className="text-link font-medium underline underline-offset-4"
          >
            Open {state.created.name}
          </Link>
        </p>
      ) : (
        <FormMessage state={state} />
      )}
      <Submit pending={pending} label="Add brand" />
    </form>
  );
}

export function EditBrandForm({
  brand,
  managers,
}: {
  brand: BrandRecord;
  managers: Option[] | null;
}) {
  const filled = useFilled(brand, "updated_at");
  return (
    <EditBrandFields key={filled.round} filled={filled} managers={managers} />
  );
}

function EditBrandFields({
  filled,
  managers,
}: {
  filled: Filled<BrandRecord>;
  managers: Option[] | null;
}) {
  const [state, action, pending] = useFilledAction(saveBrand, filled);
  const brand = filled.start;
  return (
    <form action={action} aria-label="Edit the brand" className={FORM}>
      <input type="hidden" name="id" value={brand.id} />
      <input type="hidden" name="seen" value={brand.updated_at} />
      <BrandFields
        prefix="brand-edit"
        state={state}
        brand={brand}
        managers={managers}
      />
      <Field
        id="brand-edit-cadence"
        label="Months between account reviews"
        hint="From 1 to 24. The next review is due that long after the last one held, or after client since."
        error={state.fields?.review_cadence_months}
      >
        <input
          id="brand-edit-cadence"
          name="review_cadence_months"
          inputMode="numeric"
          autoComplete="off"
          required
          defaultValue={
            state.values?.review_cadence_months ??
            String(brand.review_cadence_months ?? 3)
          }
          className={INPUT}
        />
      </Field>
      <Field
        id="brand-edit-status"
        label="Status"
        hint="On notice: invoices and reports go on, deliverables stop after the last day of the contracts. Paused or churned: from today no deliverables and no daily report, and no more invoices of contracts that run without an agreed end; churned also stops the monthly report. When the client leaves, end the contracts on the Billing tab first: then every invoice up to the last day is still asked for."
        error={state.fields?.status}
      >
        <FormSelect
          id="brand-edit-status"
          name="status"
          defaultValue={state.values?.status ?? brand.status}
          className={INPUT}
        >
          {ENUM_VALUES.brand_status
            // Onboarding starts and ends with the deal (docs/02 F5).
            .filter((v) => v !== "onboarding" || brand.status === "onboarding")
            .map((v) => (
              <option key={v} value={v}>
                {enumLabel("brand_status", v)}
              </option>
            ))}
        </FormSelect>
      </Field>
      <p className="text-muted-foreground text-xs">
        With a new name the brand keeps its web address, so old links still open
        it.
      </p>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <SaveFilled filled={filled} pending={pending} label="Save brand" />
    </form>
  );
}

/**
 * Archives a contact. `successors`: the other contacts, when this is the only
 * day-to-day contact and one of them has to take over. `last`: no other
 * contact is left, which has to be confirmed.
 */
export function ArchiveContactForm({
  id,
  name,
  successors,
  last,
}: {
  id: string;
  name: string;
  successors: Option[] | null;
  last: boolean;
}) {
  const [state, action, pending] = useAnnouncedAction(
    setContactArchived,
    `${name} is archived and listed in History.`,
  );
  return (
    <form action={action} aria-label={`Archive ${name}`} className={FORM}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="archived" value="true" />
      <p className="text-muted-foreground">
        {name} leaves this list and stays in History, where the contact can be
        brought back.
      </p>
      {successors ? (
        <Field
          id={`contact-${id}-next`}
          label="New day-to-day contact"
          error={state.fields?.next_primary}
        >
          <FormSelect
            id={`contact-${id}-next`}
            name="next_primary"
            required
            defaultValue={state.values?.next_primary ?? ""}
            className={INPUT}
          >
            <option value="">Choose who takes over</option>
            {successors.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </FormSelect>
        </Field>
      ) : null}
      {last ? (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="leave_none"
            required
            defaultChecked={state.values?.leave_none === "on"}
          />
          The brand will have no client contact
        </label>
      ) : null}
      <FormMessage state={state} />
      <Submit pending={pending} label="Archive contact" />
    </form>
  );
}

export function ArchiveLinkForm({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useAnnouncedAction(
    setLinkArchived,
    `${name} is archived and listed in History.`,
  );
  return (
    <form action={action} aria-label={`Archive ${name}`} className={FORM}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="archived" value="true" />
      <p className="text-muted-foreground">
        {name} leaves this list and stays in History, where the link can be
        brought back.
      </p>
      <FormMessage state={state} />
      <Submit pending={pending} label="Archive link" />
    </form>
  );
}

/** Brings an archived contact or link back, from its line in History. */
export function BringBackForm({
  kind,
  id,
  name,
}: {
  kind: "contact" | "link";
  id: string;
  name: string;
}) {
  const [state, action, pending] = useAnnouncedAction(
    kind === "contact" ? setContactArchived : setLinkArchived,
    kind === "contact"
      ? `${name} is back under Client contacts.`
      : `${name} is back under Files and links.`,
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 pt-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="archived" value="false" />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        disabled={pending}
        aria-label={`Bring back ${name}`}
      >
        {pending ? "Saving" : "Bring back"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
