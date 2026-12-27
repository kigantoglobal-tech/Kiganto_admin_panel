"use client";

import { type ReactNode, useActionState, useId, useState } from "react";
import {
  type Filled,
  FilledNotice,
  useFilled,
  useFilledAction,
} from "@/app/(app)/brands/_components/Filled";
import type { BrandFormState } from "@/app/(app)/brands/actions";
import {
  Field,
  FormMessage,
  INPUT,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import {
  addPlatform,
  linkDealBrand,
  saveChecklistItem,
  savePlatformAccess,
} from "./Onboarding.actions";
import type { ChecklistItem, PlatformAccess } from "./Onboarding.data";
import {
  ACCESS_CODES,
  ACCESS_STEPS,
  type Platform,
  platformName,
} from "./Onboarding.platforms";

/**
 * The forms of the onboarding section. Each one that edits a stored row keeps
 * the version it was filled from (Filled.tsx): it never saves over a change
 * the person did not see. The database decides who may, and what (G-04).
 */

const FORM =
  "bg-card flex w-full max-w-xl flex-col gap-4 rounded-xl border p-4";

/** A button that shows a form below it, and hides it again. What was typed stays in the hidden form (docs/09 §6). */
export function Reveal({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-expanded={open}
        aria-controls={opened ? id : undefined}
        onClick={() => {
          setOpen(!open);
          setOpened(true);
        }}
      >
        {label}
      </Button>
      {opened ? (
        <div id={id} hidden={!open} className="w-full">
          {children}
        </div>
      ) : null}
    </div>
  );
}

function Submit({ pending, label }: { pending: boolean; label: string }) {
  return (
    <div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving" : label}
      </Button>
    </div>
  );
}

export function ChecklistItemForm({
  item,
  people,
}: {
  item: ChecklistItem;
  people: { id: string; name: string }[];
}) {
  const filled = useFilled(item, "updated_at");
  return (
    <ChecklistItemFields key={filled.round} filled={filled} people={people} />
  );
}

function ChecklistItemFields({
  filled,
  people,
}: {
  filled: Filled<ChecklistItem>;
  people: { id: string; name: string }[];
}) {
  const [state, action, pending] = useFilledAction(saveChecklistItem, filled);
  const item = filled.start;
  const id = useId();
  const v = state.values;
  const f = state.fields ?? {};
  // The panel's own items are open or not by the records; a person only sets them aside.
  const stored =
    item.by_panel && item.status !== "not_applicable" ? "pending" : item.status;
  const owner = item.owner_id;
  return (
    <form action={action} aria-label={`Update ${item.name}`} className={FORM}>
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="seen" value={item.updated_at} />
      <Field id={`${id}-status`} label="Status" error={f.status}>
        <FormSelect
          id={`${id}-status`}
          name="status"
          defaultValue={v?.status ?? stored}
          className={INPUT}
        >
          {item.by_panel ? (
            <option value="pending">Checked by the panel</option>
          ) : (
            <>
              <option value="pending">Pending</option>
              <option value="done">Done</option>
            </>
          )}
          <option value="not_applicable">Not applicable</option>
        </FormSelect>
      </Field>
      <Field
        id={`${id}-reason`}
        label="Why not applicable"
        hint="Needed only for not applicable. Everyone who can open the brand reads it. Never a password."
        error={f.na_reason}
      >
        <textarea
          id={`${id}-reason`}
          name="na_reason"
          rows={2}
          maxLength={500}
          defaultValue={v?.na_reason ?? item.na_reason ?? ""}
          className={INPUT}
        />
      </Field>
      <Field id={`${id}-owner`} label="Owner" error={f.owner_id}>
        <FormSelect
          id={`${id}-owner`}
          name="owner_id"
          defaultValue={v?.owner_id ?? owner ?? ""}
          className={INPUT}
        >
          <option value="">No owner</option>
          {owner && !people.some((person) => person.id === owner) ? (
            <option value={owner}>Someone who no longer works here</option>
          ) : null}
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field
        id={`${id}-due`}
        label="Due day"
        hint={
          item.item_code === "kickoff"
            ? "The day of the kickoff. Two days before it, open items raise an alert."
            : undefined
        }
        error={f.due_on}
      >
        <input
          id={`${id}-due`}
          type="date"
          name="due_on"
          defaultValue={v?.due_on ?? item.due_on ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <Submit pending={pending} label="Save item" />
    </form>
  );
}

export function PlatformAccessForm({ access }: { access: PlatformAccess }) {
  const filled = useFilled(access, "updated_at");
  return <PlatformAccessFields key={filled.round} filled={filled} />;
}

function PlatformAccessFields({ filled }: { filled: Filled<PlatformAccess> }) {
  const [state, action, pending] = useFilledAction(savePlatformAccess, filled);
  const access = filled.start;
  const id = useId();
  const v = state.values;
  const f = state.fields ?? {};
  return (
    <form
      action={action}
      aria-label={`Update access to ${platformName(access.platform)}`}
      className={FORM}
    >
      <input type="hidden" name="id" value={access.id} />
      <input type="hidden" name="seen" value={access.updated_at} />
      <Field
        id={`${id}-status`}
        label="Access"
        hint="Connected: you opened the account with Kiganto's own login. Never ask the client for a password, and never write one here."
        error={f.status}
      >
        <FormSelect
          id={`${id}-status`}
          name="status"
          defaultValue={v?.status ?? access.status}
          className={INPUT}
        >
          {ACCESS_CODES.map((code) => (
            <option key={code} value={code}>
              {ACCESS_STEPS[code].label}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field
        id={`${id}-reason`}
        label="Why not needed"
        hint="Needed only for not needed. Everyone who can open the brand reads it. Never a password."
        error={f.not_needed_reason}
      >
        <input
          id={`${id}-reason`}
          name="not_needed_reason"
          maxLength={500}
          autoComplete="off"
          defaultValue={v?.not_needed_reason ?? access.not_needed_reason ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <Submit pending={pending} label="Save access" />
    </form>
  );
}

export function AddPlatformForm({
  brandId,
  platforms,
}: {
  brandId: string;
  platforms: Platform[];
}) {
  const [state, action, pending] = useActionState<BrandFormState, FormData>(
    keepTyped(addPlatform, "harmless"),
    {},
  );
  const id = useId();
  return (
    <form action={action} aria-label="Add a platform" className={FORM}>
      <input type="hidden" name="brand_id" value={brandId} />
      <Field id={id} label="Platform" error={state.fields?.platform}>
        <FormSelect
          id={id}
          name="platform"
          defaultValue={state.values?.platform ?? ""}
          className={INPUT}
        >
          <option value="">Choose a platform</option>
          {platforms.map((code) => (
            <option key={code} value={code}>
              {platformName(code)}
            </option>
          ))}
        </FormSelect>
      </Field>
      <FormMessage state={state} />
      <Submit pending={pending} label="Add platform" />
    </form>
  );
}

interface Link {
  brand_id: string | null;
}

/** Before the onboarding: a client Kiganto already works for keeps its brand. */
export function LinkBrandForm({
  dealId,
  brandId,
  company,
  choices,
}: {
  dealId: string;
  brandId: string | null;
  company: string;
  choices: { id: string; name: string }[];
}) {
  const filled = useFilled<Link>({ brand_id: brandId }, "brand_id");
  return (
    <LinkBrandFields
      key={filled.round}
      filled={filled}
      dealId={dealId}
      company={company}
      choices={choices}
    />
  );
}

function LinkBrandFields({
  filled,
  dealId,
  company,
  choices,
}: {
  filled: Filled<Link>;
  dealId: string;
  company: string;
  choices: { id: string; name: string }[];
}) {
  const [state, action, pending] = useFilledAction(linkDealBrand, filled);
  const id = useId();
  const linked = filled.start.brand_id ?? "";
  return (
    <form action={action} aria-label="Brand of this deal" className={FORM}>
      <input type="hidden" name="deal_id" value={dealId} />
      <input type="hidden" name="seen" value={linked} />
      <Field
        id={id}
        label="Brand"
        hint="Choose a brand only when this company is a client already."
        error={state.fields?.brand_id}
      >
        <FormSelect
          id={id}
          name="brand_id"
          defaultValue={state.values?.brand_id ?? linked}
          className={INPUT}
        >
          <option value="">A new brand: {company}</option>
          {linked && !choices.some((brand) => brand.id === linked) ? (
            <option value={linked}>The brand it is linked to now</option>
          ) : null}
          {choices.map((brand) => (
            <option key={brand.id} value={brand.id}>
              {brand.name}
            </option>
          ))}
        </FormSelect>
      </Field>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <Submit pending={pending} label="Save brand" />
    </form>
  );
}
