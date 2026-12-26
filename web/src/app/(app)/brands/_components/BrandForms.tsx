"use client";

import { type ReactNode, useActionState, useState } from "react";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { ENUM_VALUES, enumLabel, type EnumValue } from "@/lib/enums";
import {
  addMember,
  type BrandFormState,
  endMember,
  reviewHealth,
  saveContact,
  saveLink,
} from "../actions";
import type { BrandContact, BrandLink } from "../_lib/brand-data";

type Action = (
  previous: BrandFormState,
  formData: FormData,
) => Promise<BrandFormState>;

function useForm(action: Action) {
  return useActionState<BrandFormState, FormData>(action, {});
}

/** A form that opens in place, so the page behind never moves away (docs/09 §6). */
export function Disclosure({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <details className="text-sm">
      <summary className="text-link focus-visible:ring-ring/50 w-fit cursor-pointer rounded py-0.5 font-medium outline-none focus-visible:ring-3">
        {label}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

function Save({ pending, label }: { pending: boolean; label: string }) {
  return (
    <div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving" : label}
      </Button>
    </div>
  );
}

/** The weekly health review: amber and red ask for the reason (docs/02 F7, docs/09 §6). */
export function HealthForm({
  brandId,
  health,
  reason,
}: {
  brandId: string;
  health: EnumValue<"health"> | null;
  reason: string | null;
}) {
  const [state, action, pending] = useForm(reviewHealth);
  const [colour, setColour] = useState<string>(health ?? "");
  return (
    <form
      action={action}
      aria-label="Review the brand's health"
      className="flex max-w-xl flex-col gap-4"
    >
      <input type="hidden" name="brand_id" value={brandId} />
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">Health this week</legend>
        <div className="flex flex-wrap gap-4">
          {ENUM_VALUES.health.map((value) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="health"
                value={value}
                required
                defaultChecked={(state.values?.health ?? health) === value}
                onChange={() => setColour(value)}
              />
              {enumLabel("health", value)}
            </label>
          ))}
        </div>
        {state.fields?.health ? (
          <p className="text-status-critical text-sm">{state.fields.health}</p>
        ) : null}
      </fieldset>
      {colour === "amber" || colour === "red" ? (
        <Field
          id="health-reason"
          label="Reason"
          hint="Everyone who can open the brand reads this, later in History too."
          error={state.fields?.reason}
        >
          <textarea
            // The stored reason belongs to the stored colour; a new colour asks for its own.
            key={colour}
            id="health-reason"
            name="reason"
            rows={2}
            required
            maxLength={500}
            defaultValue={
              state.values?.health === colour
                ? (state.values.reason ?? "")
                : colour === health
                  ? (reason ?? "")
                  : ""
            }
            className={INPUT}
          />
        </Field>
      ) : null}
      <FormMessage state={state} />
      <Save pending={pending} label="Save review" />
    </form>
  );
}

const CONTACT_TICKS = [
  ["is_primary", "Day-to-day contact"],
  ["is_decision_maker", "Signs off scope and spend"],
  ["is_billing", "Receives invoices"],
  ["is_approver", "Approves creatives"],
  ["receives_daily_report", "Gets the daily report"],
  ["whatsapp_opt_in", "Agreed to WhatsApp messages"],
] as const;

export function ContactForm({
  brandId,
  contact,
  startsPrimary = false,
}: {
  brandId: string;
  contact?: BrandContact;
  /** Tick "Day-to-day contact" on a new contact: the brand has none yet. */
  startsPrimary?: boolean;
}) {
  const [state, action, pending] = useForm(saveContact);
  const key = contact?.id ?? "new";
  // After a refused save the form shows what was typed, ticks included.
  const v = state.values;
  const text = (
    name: "name" | "designation" | "email" | "phone",
    label: string,
    type = "text",
  ) => (
    <Field
      id={`contact-${key}-${name}`}
      label={label}
      error={state.fields?.[name]}
    >
      <input
        id={`contact-${key}-${name}`}
        name={name}
        type={type}
        required={name === "name"}
        autoComplete="off"
        defaultValue={v ? (v[name] ?? "") : (contact?.[name] ?? "")}
        className={INPUT}
      />
    </Field>
  );
  return (
    <form
      action={action}
      aria-label={contact ? `Edit ${contact.name}` : "Add a contact"}
      className="flex max-w-xl flex-col gap-4"
    >
      <input type="hidden" name="brand_id" value={brandId} />
      {contact ? <input type="hidden" name="id" value={contact.id} /> : null}
      {text("name", "Name")}
      {text("designation", "Role at the client (optional)")}
      {text("email", "Email (optional)", "email")}
      {text("phone", "Phone or WhatsApp (optional)", "tel")}
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">This person</legend>
        {CONTACT_TICKS.map(([name, label]) => (
          <label key={name} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name={name}
              defaultChecked={
                v
                  ? v[name] === "on"
                  : contact
                    ? contact[name] === true
                    : startsPrimary && name === "is_primary"
              }
            />
            {label}
          </label>
        ))}
      </fieldset>
      <FormMessage state={state} />
      <Save
        pending={pending}
        label={contact ? "Save contact" : "Add contact"}
      />
    </form>
  );
}

export function MemberForm({
  brandId,
  people,
  roles,
  today,
}: {
  brandId: string;
  people: Option[];
  roles: EnumValue<"member_role">[];
  today: string;
}) {
  const [state, action, pending] = useForm(addMember);
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <form
      action={action}
      aria-label="Add a person to the brand"
      className="flex max-w-xl flex-col gap-4"
    >
      <input type="hidden" name="brand_id" value={brandId} />
      <Field
        id="member-person"
        label="Person"
        hint="They join for their own department."
        error={f.person_id}
      >
        <FormSelect
          id="member-person"
          name="person_id"
          required
          defaultValue={v.person_id ?? ""}
          className={INPUT}
        >
          <option value="">Choose a person</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field id="member-role" label="Role on the brand" error={f.role_on_brand}>
        <FormSelect
          id="member-role"
          name="role_on_brand"
          required
          defaultValue={v.role_on_brand ?? "executor"}
          className={INPUT}
        >
          {roles.map((role) => (
            <option key={role} value={role}>
              {enumLabel("member_role", role)}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field id="member-from" label="From" error={f.from_date}>
        <input
          id="member-from"
          type="date"
          name="from_date"
          required
          defaultValue={v.from_date ?? today}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <Save pending={pending} label="Add to the brand" />
    </form>
  );
}

/** Sets a member's last day, or corrects the one that was set (`ended`). */
export function EndMemberForm({
  id,
  person,
  from,
  ended,
  today,
}: {
  id: string;
  person: string;
  from: string;
  ended: string | null;
  today: string;
}) {
  const [state, action, pending] = useForm(endMember);
  return (
    <form
      action={action}
      aria-label={
        ended
          ? `Correct ${person}'s last day on the brand`
          : `End ${person}'s time on the brand`
      }
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="id" value={id} />
      {ended ? <input type="hidden" name="ended" value={ended} /> : null}
      <Field
        id={`member-end-${id}`}
        label="Last day"
        error={state.fields?.to_date}
      >
        <input
          id={`member-end-${id}`}
          type="date"
          name="to_date"
          required
          min={from}
          // A last day that has passed stays in the past (the database holds it).
          max={ended && ended < today ? today : undefined}
          defaultValue={
            state.values?.to_date ?? ended ?? (from > today ? from : today)
          }
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <Save pending={pending} label={ended ? "Save last day" : "End"} />
    </form>
  );
}

export function LinkForm({
  brandId,
  link,
}: {
  brandId: string;
  link?: BrandLink;
}) {
  const [state, action, pending] = useForm(saveLink);
  const key = link?.id ?? "new";
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <form
      action={action}
      aria-label={
        link
          ? `Edit ${link.label || enumLabel("link_kind", link.kind)}`
          : "Add a link"
      }
      className="flex max-w-xl flex-col gap-4"
    >
      <input type="hidden" name="brand_id" value={brandId} />
      {link ? <input type="hidden" name="id" value={link.id} /> : null}
      <Field id={`link-${key}-kind`} label="Platform" error={f.kind}>
        <FormSelect
          id={`link-${key}-kind`}
          name="kind"
          required
          defaultValue={v.kind ?? link?.kind ?? "drive_folder"}
          className={INPUT}
        >
          {ENUM_VALUES.link_kind.map((kind) => (
            <option key={kind} value={kind}>
              {enumLabel("link_kind", kind)}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field id={`link-${key}-label`} label="Name (optional)" error={f.label}>
        <input
          id={`link-${key}-label`}
          name="label"
          maxLength={100}
          defaultValue={v.label ?? link?.label ?? ""}
          className={INPUT}
        />
      </Field>
      <Field
        id={`link-${key}-url`}
        label="Address"
        hint="A full https address. Never a password or a sign-in code."
        error={f.url}
      >
        <input
          id={`link-${key}-url`}
          name="url"
          type="url"
          required
          placeholder="https://"
          defaultValue={v.url ?? link?.url ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <Save pending={pending} label={link ? "Save link" : "Add link"} />
    </form>
  );
}
