"use client";

import { type ReactNode, useActionState } from "react";
import {
  type Filled,
  FilledNotice,
  SaveFilled,
  useAnnouncedAction,
  useFilled,
  useFilledAction,
} from "@/app/(app)/brands/_components/Filled";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormGrid } from "@/components/data/FormCard";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button, buttonVariants } from "@/components/ui/button";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import { toRupeesString } from "@/lib/format";
import { keepTyped } from "@/lib/keep-typed";
import type { Campaign, Change } from "../_lib/data";
import { type Account, PLATFORM, TIME_ZONES } from "../_lib/model";
import {
  addAccount,
  addChange,
  addCheck,
  askStudio,
  saveCampaign,
  saveChange,
  saveDetails,
  saveLimits,
  saveStudioLink,
  setAccountArchived,
} from "../actions";

const FORM = "flex max-w-xl flex-col gap-4";
const WIDE = `${INPUT} w-full min-w-0`;
type Fields = Record<string, string>;

function Options({ of, none }: { of: readonly Option[]; none?: string }) {
  return (
    <>
      {none === undefined ? null : <option value="">{none}</option>}
      {of.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </>
  );
}

const PLATFORMS: Option[] = ENUM_VALUES.ad_platform.map((p) => ({
  id: p,
  label: PLATFORM[p],
}));
const OBJECTIVES: Option[] = ENUM_VALUES.ad_objective.map((o) => ({
  id: o,
  label: enumLabel("ad_objective", o),
}));

// ------------------------------------------------------------------ an account

/** Platform, number, time zone: what says which account it is. */
function NumberFields({
  id,
  brands,
  start,
  errors,
  locked = false,
  zone = true,
}: {
  id: string;
  brands: readonly Option[];
  start: Fields;
  errors: Fields;
  /** The account was read: its platform, number and time zone stay (the database refuses it too). */
  locked?: boolean;
  /** May type the time zone. */
  zone?: boolean;
}) {
  const zones = [
    ...new Set([...(start.time_zone ? [start.time_zone] : []), ...TIME_ZONES]),
  ].map((zone) => ({ id: zone, label: zone.replaceAll("_", " ") }));
  return (
    <>
      <Field id={`${id}-brand`} label="Brand" error={errors.brand_id}>
        <FormSelect
          id={`${id}-brand`}
          name="brand_id"
          defaultValue={start.brand_id ?? ""}
          required
          className={WIDE}
        >
          <Options of={brands} none="Choose a brand" />
        </FormSelect>
      </Field>
      {locked ? (
        <>
          <input type="hidden" name="platform" value={start.platform} />
          <input type="hidden" name="external_id" value={start.external_id} />
          <p className="text-muted-foreground text-sm">
            The platform and the number stay, because this account has been read
            already. The time zone is the platform&apos;s own.
          </p>
        </>
      ) : (
        <>
          <Field id={`${id}-platform`} label="Platform" error={errors.platform}>
            <FormSelect
              id={`${id}-platform`}
              name="platform"
              defaultValue={start.platform ?? "meta"}
              className={WIDE}
            >
              <Options of={PLATFORMS} />
            </FormSelect>
          </Field>
          <Field
            id={`${id}-number`}
            label="Account number"
            hint="Only the digits: without act_ for Meta, without dashes for Google Ads."
            error={errors.external_id}
          >
            <input
              id={`${id}-number`}
              name="external_id"
              inputMode="numeric"
              autoComplete="off"
              maxLength={40}
              required
              defaultValue={start.external_id}
              className={WIDE}
            />
          </Field>
        </>
      )}
      {locked || !zone ? (
        <input type="hidden" name="time_zone" value={start.time_zone} />
      ) : (
        <Field
          id={`${id}-zone`}
          label="Time zone"
          hint="As set in the ad account. The platform's own setting replaces it at the first read."
          error={errors.time_zone}
        >
          <FormSelect
            id={`${id}-zone`}
            name="time_zone"
            defaultValue={start.time_zone ?? "Asia/Kolkata"}
            className={WIDE}
          >
            <Options of={zones} />
          </FormSelect>
        </Field>
      )}
      {locked || zone ? null : (
        <p className="text-muted-foreground text-sm">
          A Team Lead or the Digital Marketing Head corrects the time zone.
        </p>
      )}
    </>
  );
}

const MONEY = [
  [
    "daily_cap",
    "Daily cap (₹)",
    "Alerts at 85% and 100%. The panel never pauses anything.",
  ],
  [
    "monthly_budget",
    "Monthly budget (₹)",
    "Leave it empty to use the share of the channel Meta or Google in the brand's approved budget plan.",
  ],
  ["cpl_target", "Target cost per lead (₹)", undefined],
  ["cpa_target", "Target cost per purchase (₹)", undefined],
] as const;

/** The names in the first part of the limits, which stands open; the rest is behind "More limits". */
const FIRST = ["daily_cap", "monthly_budget", "roas_floor"];

/**
 * Caps, budget, targets, objective and owner: the Team Lead's and the Digital
 * Marketing Head's. On the account's page (`folded`) the cap, the budget and
 * the floor stand open, as they change most (P:1335).
 */
function LimitFields({
  id,
  owners,
  start,
  errors,
  rupees = true,
  folded = false,
}: {
  id: string;
  /** null: chosen later, on the account's own page. */
  owners: readonly Option[] | null;
  start: Fields;
  errors: Fields;
  /** Rupee limits are for accounts in rupees; the stored ones go back unchanged. */
  rupees?: boolean;
  folded?: boolean;
}) {
  const money = (some: typeof MONEY | readonly (typeof MONEY)[number][]) =>
    some.map(([name, label, hint]) =>
      rupees ? (
        <Field
          key={name}
          id={`${id}-${name}`}
          label={label}
          hint={hint}
          error={errors[name]}
        >
          <input
            id={`${id}-${name}`}
            name={name}
            inputMode="decimal"
            autoComplete="off"
            defaultValue={start[name]}
            className={WIDE}
          />
        </Field>
      ) : (
        <input key={name} type="hidden" name={name} value={start[name]} />
      ),
    );
  const objective = (
    <Field
      id={`${id}-objective`}
      label="Main objective"
      hint="ROAS is judged for sales accounts only."
      error={errors.objective}
    >
      <FormSelect
        id={`${id}-objective`}
        name="objective"
        defaultValue={start.objective ?? ""}
        className={WIDE}
      >
        <Options of={OBJECTIVES} none="Not set" />
      </FormSelect>
    </Field>
  );
  const owner = owners ? (
    <Field
      id={`${id}-owner`}
      label="Ads owner"
      hint="Gets the alerts of this account. Only people on the brand are listed."
      error={errors.owner_id}
    >
      <FormSelect
        id={`${id}-owner`}
        name="owner_id"
        defaultValue={start.owner_id ?? ""}
        className={WIDE}
      >
        <Options of={owners} none="Nobody: the Team Lead gets them" />
      </FormSelect>
    </Field>
  ) : null;
  const floor = (
    <Field
      id={`${id}-floor`}
      label="ROAS floor"
      hint="An alert is raised under it. Empty means 2.0."
      error={errors.roas_floor}
    >
      <input
        id={`${id}-floor`}
        name="roas_floor"
        inputMode="decimal"
        autoComplete="off"
        defaultValue={start.roas_floor}
        className={WIDE}
      />
    </Field>
  );
  const noMoney = rupees ? null : (
    <p className="text-muted-foreground text-sm">
      Caps, budgets and cost targets are in rupees, so this account has none.
    </p>
  );
  if (!folded)
    return (
      <>
        {objective}
        {owner}
        {money(MONEY)}
        {noMoney}
        {floor}
      </>
    );
  const first = MONEY.filter(([name]) => FIRST.includes(name));
  const rest = MONEY.filter(([name]) => !FIRST.includes(name));
  // A refused field may not be hidden.
  const refused = Object.keys(errors).some((name) => !FIRST.includes(name));
  return (
    <>
      {noMoney}
      <FormGrid>
        {money(first)}
        {floor}
      </FormGrid>
      <details open={refused || undefined} className="text-sm">
        <summary className="text-link w-fit cursor-pointer rounded py-0.5 font-medium">
          Objective, owner and cost targets
        </summary>
        <FormGrid className="mt-3">
          {objective}
          {owner}
          {money(rest)}
        </FormGrid>
      </details>
    </>
  );
}

/** Enters an account. The page goes to the account when it is saved. */
export function NewAccountForm({
  brands,
  brandId = "",
  limits,
}: {
  brands: readonly Option[];
  brandId?: string;
  /** May set caps, budget and targets. */
  limits: boolean;
}) {
  const [state, action, pending] = useActionState(
    keepTyped(addAccount, "harmless"),
    {},
  );
  const start = state.values ?? { brand_id: brandId };
  const errors = state.fields ?? {};
  return (
    <form action={action} aria-label="Add an ad account" className={FORM}>
      <NumberFields id="new" brands={brands} start={start} errors={errors} />
      <Field
        id="new-currency"
        label="Currency"
        hint="Three letters. The platform's own setting replaces it at the first read."
        error={errors.currency}
      >
        <input
          id="new-currency"
          name="currency"
          maxLength={3}
          autoComplete="off"
          defaultValue={start.currency ?? "INR"}
          className={`${INPUT} w-24 uppercase`}
        />
      </Field>
      {limits ? (
        <LimitFields id="new" owners={null} start={start} errors={errors} />
      ) : (
        <p className="text-muted-foreground text-sm">
          A Team Lead or the Digital Marketing Head adds the cap, the budget and
          the targets.
        </p>
      )}
      <p className="text-muted-foreground text-sm">
        It starts as &quot;Request sent&quot; and shows as connected once the
        client has shared the account with Kiganto and it was read.
      </p>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Add account"}
        </Button>
      </div>
    </form>
  );
}

type Versioned = Account & { version: string };

/** The brand it belongs to, its number while it was never read, and its time zone. */
export function DetailsForm({
  account,
  brands,
  zone,
}: {
  account: Versioned;
  brands: readonly Option[];
  zone: boolean;
}) {
  const filled = useFilled(account, "version");
  return (
    <DetailsFields
      key={filled.round}
      filled={filled}
      brands={brands}
      zone={zone}
    />
  );
}

function DetailsFields({
  filled,
  brands,
  zone,
}: {
  filled: Filled<Versioned>;
  brands: readonly Option[];
  zone: boolean;
}) {
  const [state, action, pending] = useFilledAction(saveDetails, filled);
  const { start } = filled;
  return (
    <form
      action={action}
      aria-label="Change the account's details"
      className={FORM}
    >
      <Seen id={start.id} seen={start.version} />
      <NumberFields
        id="details"
        brands={brands}
        locked={start.last_synced_at !== null}
        zone={zone}
        start={
          state.values ?? {
            brand_id: start.brand_id,
            platform: start.platform,
            external_id: start.external_id,
            time_zone: start.time_zone ?? "Asia/Kolkata",
          }
        }
        errors={state.fields ?? {}}
      />
      <Save
        filled={filled}
        state={state}
        pending={pending}
        label="Save details"
      />
    </form>
  );
}

const paise = (value: number | null) =>
  value === null ? "" : toRupeesString(value);

export function LimitsForm({
  account,
  owners,
}: {
  account: Versioned;
  owners: readonly Option[];
}) {
  const filled = useFilled(account, "version");
  return <LimitsFields key={filled.round} filled={filled} owners={owners} />;
}

function LimitsFields({
  filled,
  owners,
}: {
  filled: Filled<Versioned>;
  owners: readonly Option[];
}) {
  const [state, action, pending] = useFilledAction(saveLimits, filled);
  const { start } = filled;
  return (
    <form
      action={action}
      aria-label="Change the cap, budget and targets"
      className="flex flex-col gap-4"
    >
      <Seen id={start.id} seen={start.version} />
      <LimitFields
        id="limits"
        folded
        owners={owners}
        rupees={start.currency === "INR"}
        start={
          state.values ?? {
            objective: start.objective ?? "",
            owner_id: start.owner_id ?? "",
            daily_cap: paise(start.daily_cap),
            monthly_budget: paise(start.monthly_budget),
            cpl_target: paise(start.cpl_target),
            cpa_target: paise(start.cpa_target),
            roas_floor: start.roas_floor?.toString() ?? "",
          }
        }
        errors={state.fields ?? {}}
      />
      <Save
        filled={filled}
        state={state}
        pending={pending}
        label="Save cap and targets"
      />
    </form>
  );
}

function Seen({ id, seen }: { id: string; seen: string }) {
  return (
    <>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="seen" value={seen} />
    </>
  );
}

function Save<T>({
  filled,
  state,
  pending,
  label,
}: {
  filled: Filled<T>;
  state: Parameters<typeof FilledNotice>[0]["state"];
  pending: boolean;
  label: string;
}) {
  return (
    <>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <SaveFilled filled={filled} pending={pending} label={label} />
    </>
  );
}

/** Archives the account, or brings it back. Its result is said in the panel around it. */
export function ArchiveForm({
  id,
  archived,
}: {
  id: string;
  archived: boolean;
}) {
  const [state, action, pending] = useAnnouncedAction(
    setAccountArchived,
    archived
      ? "The account is back and will be read again."
      : "The account is archived. Its figures stay.",
  );
  return (
    <form
      action={action}
      aria-label={archived ? "Bring the account back" : "Archive the account"}
      className="flex flex-col items-start gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="archived" value={archived ? "no" : "yes"} />
      {archived ? null : (
        <p className="text-muted-foreground max-w-xl text-sm">
          Archive an account that is no longer used. It is not read any more and
          raises no alerts; its figures and its log stay. Nothing changes at the
          platform.
        </p>
      )}
      <FormMessage state={state} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Saving" : archived ? "Bring back" : "Archive the account"}
      </Button>
    </form>
  );
}

// ------------------------------------------------------------------ campaigns

type Planned = Pick<Campaign, "id" | "planned_launch_on" | "priority"> & {
  version: string;
  label: string;
};

/** The planned launch day, and for a Team Lead the priority mark. */
export function CampaignForm({
  campaign,
  setsPriority,
}: {
  campaign: Planned;
  setsPriority: boolean;
}) {
  const filled = useFilled(campaign, "version");
  return (
    <CampaignFields
      key={filled.round}
      filled={filled}
      setsPriority={setsPriority}
    />
  );
}

function CampaignFields({
  filled,
  setsPriority,
}: {
  filled: Filled<Planned>;
  setsPriority: boolean;
}) {
  const [state, action, pending] = useFilledAction(saveCampaign, filled);
  const { start } = filled;
  const id = `campaign-${start.id}`;
  return (
    <form
      action={action}
      aria-label={`Launch plan of ${start.label}`}
      className="flex w-64 flex-col gap-3 whitespace-normal"
    >
      <Seen id={start.id} seen={start.version} />
      <Field
        id={`${id}-day`}
        label="Planned launch"
        error={state.fields?.planned_launch_on}
      >
        <input
          id={`${id}-day`}
          type="date"
          name="planned_launch_on"
          defaultValue={
            state.values?.planned_launch_on ?? start.planned_launch_on ?? ""
          }
          className={WIDE}
        />
      </Field>
      {setsPriority ? (
        <label className="flex items-start gap-2 text-sm">
          <input type="hidden" name="sets_priority" value="1" />
          <input
            type="checkbox"
            name="priority"
            defaultChecked={
              state.values
                ? state.values.priority === "on"
                : start.priority === true
            }
            className="mt-1"
          />
          Priority campaign: its tracking is checked every week
        </label>
      ) : null}
      <Save filled={filled} state={state} pending={pending} label="Save plan" />
    </form>
  );
}

// ------------------------------------------------------------------ an ad

interface Linked {
  id: string;
  label: string;
  studio_item_id: string | null;
  version: string;
}

/** The Studio item an ad was made from, so its results can be read beside the work. */
export function StudioLinkForm({
  ad,
  items,
}: {
  ad: Linked;
  items: readonly Option[];
}) {
  const filled = useFilled(ad, "version");
  return <StudioLinkFields key={filled.round} filled={filled} items={items} />;
}

function StudioLinkFields({
  filled,
  items,
}: {
  filled: Filled<Linked>;
  items: readonly Option[];
}) {
  const [state, action, pending] = useFilledAction(saveStudioLink, filled);
  const { start } = filled;
  const id = `ad-studio-${start.id}`;
  const now = start.studio_item_id;
  // The stored item stays a choice, also when it is cancelled or not theirs to read.
  const choices =
    now && !items.some((item) => item.id === now)
      ? [{ id: now, label: "The item it has now" }, ...items]
      : items;
  return (
    <form
      action={action}
      aria-label={`Studio item of ${start.label}`}
      className="flex w-64 flex-col gap-3 whitespace-normal"
    >
      <Seen id={start.id} seen={start.version} />
      <Field id={id} label="Made from" error={state.fields?.studio_item_id}>
        <FormSelect
          id={id}
          name="studio_item_id"
          defaultValue={state.values?.studio_item_id ?? now ?? ""}
          className={WIDE}
        >
          <Options of={choices} none="Not linked" />
        </FormSelect>
      </Field>
      <Save filled={filled} state={state} pending={pending} label="Save link" />
    </form>
  );
}

/**
 * Asks Studio to replace a tired ad (P:1344), as a handoff that names it. The
 * day of the settings is filled in (public.ad_replacement_due); the person may
 * choose another. When it is sent, the form goes and the row says when Studio
 * was asked.
 */
export function AskStudioForm({
  ad,
  today,
  due,
}: {
  ad: { id: string; brand_id: string; label: string };
  today: string;
  /** The day it has to be replaced by when asked today; null when it could not be read. */
  due: string | null;
}) {
  const [state, action, pending] = useAnnouncedAction(
    askStudio,
    `Studio is asked to replace ${ad.label}. The handoff's remarks are the place for the brief.`,
  );
  const id = `ask-${ad.id}`;
  return (
    <details>
      <summary
        className={buttonVariants({
          variant: "outline",
          size: "sm",
          className:
            "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
        })}
      >
        Ask Studio to replace
        <span className="sr-only">: {ad.label}</span>
      </summary>
      <form
        action={action}
        aria-label={`Ask Studio to replace ${ad.label}`}
        className="mt-3 flex w-52 max-w-full flex-col gap-3 text-left whitespace-normal"
      >
        <input type="hidden" name="ad_creative_id" value={ad.id} />
        <input type="hidden" name="brand_id" value={ad.brand_id} />
        <Field
          id={id}
          label="Needed by"
          hint={
            due
              ? "The time agreed for a tired ad, in working days. You can choose another day."
              : undefined
          }
          error={state.fields?.due_on}
        >
          <input
            id={id}
            type="date"
            name="due_on"
            min={today}
            required
            defaultValue={state.values?.due_on ?? due ?? undefined}
            className={WIDE}
          />
        </Field>
        <FormMessage state={state} />
        <div>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Sending" : "Send to Studio"}
          </Button>
        </div>
      </form>
    </details>
  );
}

// ------------------------------------------------------------------ change log

function Words({
  id,
  name,
  label,
  hint,
  value,
  error,
  required = false,
}: {
  id: string;
  name: string;
  label: string;
  hint?: string;
  value?: string | null;
  error?: string;
  required?: boolean;
}) {
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <textarea
        id={id}
        name={name}
        rows={2}
        maxLength={2000}
        required={required}
        defaultValue={value ?? ""}
        className={WIDE}
      />
    </Field>
  );
}

function ChangeFields({
  id,
  campaigns,
  start,
  errors,
}: {
  id: string;
  campaigns: readonly Option[];
  start: Record<string, string | null | undefined>;
  errors: Fields;
}) {
  return (
    <>
      <Field id={`${id}-campaign`} label="Campaign" error={errors.campaign_id}>
        <FormSelect
          id={`${id}-campaign`}
          name="campaign_id"
          defaultValue={start.campaign_id ?? ""}
          className={WIDE}
        >
          <Options of={campaigns} none="The whole account" />
        </FormSelect>
      </Field>
      <Words
        id={`${id}-change`}
        name="change"
        label="What was changed"
        required
        value={start.change}
        error={errors.change}
      />
      <Words
        id={`${id}-reason`}
        name="reason"
        label="Why"
        required
        value={start.reason}
        error={errors.reason}
      />
      <Words
        id={`${id}-effect`}
        name="expected_effect"
        label="Expected effect"
        hint="What it should do, and by when."
        value={start.expected_effect}
        error={errors.expected_effect}
      />
    </>
  );
}

/** Records a change somebody made at the platform. The panel makes none itself (Q-25). */
export function NewChangeForm({
  accountId,
  campaigns,
}: {
  accountId: string;
  campaigns: readonly Option[];
}) {
  const [state, action, pending] = useActionState(keepTyped(addChange), {});
  return (
    <form action={action} aria-label="Record a change" className={FORM}>
      <input type="hidden" name="ad_account_id" value={accountId} />
      <ChangeFields
        id="new-change"
        campaigns={campaigns}
        start={state.values ?? {}}
        errors={state.fields ?? {}}
      />
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Record the change"}
        </Button>
      </div>
    </form>
  );
}

/** The result after 3 to 7 days; for whoever recorded the change, the rest of it too. */
export function ChangeForm({
  entry,
  campaigns,
  mine,
}: {
  entry: Change;
  campaigns: readonly Option[];
  mine: boolean;
}) {
  const filled = useFilled(entry, "updated_at");
  return (
    <EntryFields
      key={filled.round}
      filled={filled}
      campaigns={campaigns}
      mine={mine}
    />
  );
}

function EntryFields({
  filled,
  campaigns,
  mine,
}: {
  filled: Filled<Change>;
  campaigns: readonly Option[];
  mine: boolean;
}) {
  const [state, action, pending] = useFilledAction(saveChange, filled);
  const start = state.values ?? filled.start;
  const errors = state.fields ?? {};
  const id = `change-${filled.start.id}`;
  return (
    <form
      action={action}
      aria-label={mine ? "Change this entry" : "Write the result"}
      className={FORM}
    >
      <Seen id={filled.start.id} seen={filled.start.updated_at} />
      {mine ? (
        <>
          <input type="hidden" name="mine" value="1" />
          <ChangeFields
            id={id}
            campaigns={campaigns}
            start={start as Record<string, string | null>}
            errors={errors}
          />
        </>
      ) : null}
      <Words
        id={`${id}-result`}
        name="result"
        label="Result"
        hint="What happened after 3 to 7 days."
        value={start.result}
        error={errors.result}
      />
      <Save
        filled={filled}
        state={state}
        pending={pending}
        label="Save entry"
      />
    </form>
  );
}

// ------------------------------------------------------------------ tracking

const LOOKED: Option[] = [
  { id: "works", label: "Works" },
  { id: "broken", label: "Does not work" },
];

export function NewCheckForm({
  accountId,
  today,
}: {
  accountId: string;
  today: string;
}) {
  const [state, action, pending] = useActionState(keepTyped(addCheck), {});
  const v = state.values ?? {};
  const f = state.fields ?? {};
  const part = (name: string, label: string, hint: string): ReactNode => (
    <Field id={`check-${name}`} label={label} hint={hint} error={f[name]}>
      <FormSelect
        id={`check-${name}`}
        name={name}
        defaultValue={v[name] ?? ""}
        className={WIDE}
      >
        <Options of={LOOKED} none="Not looked at" />
      </FormSelect>
    </Field>
  );
  return (
    <form action={action} aria-label="Record a tracking check" className={FORM}>
      <input type="hidden" name="ad_account_id" value={accountId} />
      <Field id="check-day" label="Checked on" error={f.checked_on}>
        <input
          id="check-day"
          type="date"
          name="checked_on"
          max={today}
          required
          defaultValue={v.checked_on ?? today}
          className={WIDE}
        />
      </Field>
      {part("pixel_ok", "Pixel or tag", "Does it fire on the site?")}
      {part(
        "capi_ok",
        "Conversions from the server",
        "Meta's Conversions API, or enhanced conversions for Google.",
      )}
      {part(
        "events_ok",
        "Events",
        "Do purchases, leads and their values arrive?",
      )}
      <Words
        id="check-notes"
        name="notes"
        label="Notes"
        hint="What is wrong, or what was fixed."
        value={v.notes}
        error={f.notes}
      />
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Record the check"}
        </Button>
      </div>
    </form>
  );
}
