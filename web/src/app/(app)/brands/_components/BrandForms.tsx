"use client";

import { type ReactNode, useActionState, useState } from "react";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button, buttonVariants } from "@/components/ui/button";
import { ENUM_VALUES, enumLabel, type EnumValue } from "@/lib/enums";
import { keepTyped } from "@/lib/keep-typed";
import { cn } from "@/lib/utils";
import { addDays } from "../../updates/_lib/dates";
import {
  addMember,
  type BrandFormState,
  endMember,
  reviewHealth,
  saveContact,
  saveLink,
} from "../actions";
import type { BrandContact, BrandLink, BrandRecord } from "../_lib/brand-data";
import {
  type Filled,
  FilledNotice,
  SaveFilled,
  useFilled,
  useFilledAction,
} from "./Filled";

type Action = (
  previous: BrandFormState,
  formData: FormData,
) => Promise<BrandFormState>;

function useForm(action: Action) {
  return useActionState<BrandFormState, FormData>(
    keepTyped(action, "harmless"),
    {},
  );
}

/**
 * A form that opens in place, so the page behind never moves away (docs/09
 * §6). It looks like a small button; several in a wrapping row stay beside
 * each other, and an open one takes the whole width.
 */
export function Disclosure({
  label,
  about,
  children,
}: {
  label: string;
  /** For screen readers, when a page has the same label many times: "Launch plan: Winter menu". */
  about?: string;
  children: ReactNode;
}) {
  return (
    <details className="max-w-full min-w-0 text-sm open:w-full">
      <summary
        aria-label={about ? `${label}: ${about}` : undefined}
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          "h-auto min-h-7.5 w-fit max-w-full cursor-pointer list-none text-left break-words whitespace-normal [&::-webkit-details-marker]:hidden",
          // Turned when open. A drawing, not a letter: the name stays the label.
          "after:size-1.5 after:shrink-0 after:-translate-y-px after:rotate-45 after:border-r-[1.5px] after:border-b-[1.5px] after:border-current after:content-[''] [[open]>&]:after:translate-y-px [[open]>&]:after:rotate-225",
        )}
      >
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
type Reviewed = Pick<
  BrandRecord,
  "id" | "health" | "health_reason" | "health_updated_at"
>;

export function HealthForm({ brand }: { brand: Reviewed }) {
  const filled = useFilled(brand, "health_updated_at");
  return <HealthFields key={filled.round} filled={filled} />;
}

function HealthFields({ filled }: { filled: Filled<Reviewed> }) {
  const [state, action, pending] = useFilledAction(reviewHealth, filled);
  const { id, health, health_reason: reason } = filled.start;
  const [colour, setColour] = useState<string>(health ?? "");
  return (
    <form
      action={action}
      aria-label="Review the brand's health"
      className="flex max-w-xl flex-col gap-4"
    >
      <input type="hidden" name="brand_id" value={id} />
      <input
        type="hidden"
        name="seen"
        value={filled.start.health_updated_at ?? ""}
      />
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
      <FilledNotice filled={filled} state={state} />
      <SaveFilled filled={filled} pending={pending} label="Save review" />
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
  const filled = useFilled<Partial<BrandContact>>(contact ?? {}, "updated_at");
  return (
    <ContactFields
      key={filled.round}
      brandId={brandId}
      filled={filled}
      contact={contact ? (filled.start as BrandContact) : undefined}
      startsPrimary={startsPrimary}
    />
  );
}

function ContactFields({
  brandId,
  filled,
  contact,
  startsPrimary,
}: {
  brandId: string;
  filled: Filled<Partial<BrandContact>>;
  contact?: BrandContact;
  startsPrimary: boolean;
}) {
  const [state, action, pending] = useFilledAction(
    saveContact,
    filled,
    contact ? "harmless" : "once",
  );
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
      {contact ? (
        <>
          <input type="hidden" name="id" value={contact.id} />
          <input type="hidden" name="seen" value={contact.updated_at} />
        </>
      ) : null}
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
      <FilledNotice filled={filled} state={state} />
      <SaveFilled
        filled={filled}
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
  const filled = useFilled({ to_date: ended }, "to_date");
  return (
    <EndMemberFields
      key={filled.round}
      id={id}
      person={person}
      from={from}
      filled={filled}
      today={today}
    />
  );
}

function EndMemberFields({
  id,
  person,
  from,
  filled,
  today,
}: {
  id: string;
  person: string;
  from: string;
  filled: Filled<{ to_date: string | null }>;
  today: string;
}) {
  const [state, action, pending] = useFilledAction(endMember, filled);
  const ended = filled.start.to_date;
  const passed = ended !== null && ended < today;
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
        hint={
          passed
            ? "This day has passed, so it can only move to another day before today. If they are back, add them again."
            : undefined
        }
        error={state.fields?.to_date}
      >
        <input
          id={`member-end-${id}`}
          type="date"
          name="to_date"
          required
          min={from}
          max={passed ? addDays(today, -1) : undefined}
          defaultValue={
            state.values?.to_date ?? ended ?? (from > today ? from : today)
          }
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <SaveFilled
        filled={filled}
        pending={pending}
        label={ended ? "Save last day" : "End"}
      />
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
  const filled = useFilled<Partial<BrandLink>>(link ?? {}, "updated_at");
  return (
    <LinkFields
      key={filled.round}
      brandId={brandId}
      filled={filled}
      link={link ? (filled.start as BrandLink) : undefined}
    />
  );
}

function LinkFields({
  brandId,
  filled,
  link,
}: {
  brandId: string;
  filled: Filled<Partial<BrandLink>>;
  link?: BrandLink;
}) {
  const [state, action, pending] = useFilledAction(
    saveLink,
    filled,
    link ? "harmless" : "once",
  );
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
      {link ? (
        <>
          <input type="hidden" name="id" value={link.id} />
          <input type="hidden" name="seen" value={link.updated_at} />
        </>
      ) : null}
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
      <FilledNotice filled={filled} state={state} />
      <SaveFilled
        filled={filled}
        pending={pending}
        label={link ? "Save link" : "Add link"}
      />
    </form>
  );
}
