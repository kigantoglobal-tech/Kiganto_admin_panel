"use client";

import { type ReactNode, useActionState } from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import {
  CAMPAIGN_STATUSES,
  type CreatorStatus,
  type Move,
  RATE_FORMATS,
} from "../_lib/model";
import {
  addCreator,
  createCampaign,
  createCreator,
  goLive,
  logOutreach,
  moveEntry,
  saveAssessment,
  saveCampaign,
  saveContact,
  saveDisclosure,
  saveFee,
  savePlan,
  saveProfile,
  saveResults,
  saveRights,
  updateOutreach,
} from "../actions";

/**
 * The influencer forms. React resets a form after its action; every field
 * falls back to what the action sent back, then to what is stored, so a
 * refused save keeps what the person chose (FormSelect says how).
 */

type Action = (
  previous: RegisterFormState,
  formData: FormData,
) => Promise<RegisterFormState>;
type Start = Record<string, string>;

const LINK_HINT = "A link that starts with https://. Never a password.";
const NO_CONTACT = "No phone numbers or email addresses here.";

/** One form: its fields get their value, error and unique id from here. */
function useFields(action: Action, prefix: string, start: Start = {}) {
  const [state, run, pending] = useActionState<RegisterFormState, FormData>(
    action,
    {},
  );
  const value = (name: string) => state.values?.[name] ?? start[name] ?? "";
  const wrap = (
    name: string,
    label: string,
    hint: string | undefined,
    control: ReactNode,
  ) => (
    <Field
      id={`${prefix}-${name}`}
      label={label}
      error={state.fields?.[name]}
      hint={hint}
    >
      {control}
    </Field>
  );
  const input = (
    name: string,
    label: string,
    options: {
      type?: string;
      hint?: string;
      numeric?: boolean;
      required?: boolean;
    } = {},
  ) =>
    wrap(
      name,
      label,
      options.hint,
      <input
        id={`${prefix}-${name}`}
        name={name}
        className={INPUT}
        type={options.type ?? "text"}
        inputMode={options.numeric ? "decimal" : undefined}
        required={options.required}
        autoComplete="off"
        defaultValue={value(name)}
      />,
    );
  const area = (name: string, label: string, hint?: string) =>
    wrap(
      name,
      label,
      hint,
      <textarea
        id={`${prefix}-${name}`}
        name={name}
        className={INPUT}
        rows={2}
        defaultValue={value(name)}
      />,
    );
  const select = (
    name: string,
    label: string,
    options: readonly Option[],
    empty?: string,
    hint?: string,
  ) =>
    wrap(
      name,
      label,
      hint,
      <FormSelect
        id={`${prefix}-${name}`}
        name={name}
        className={INPUT}
        defaultValue={value(name)}
      >
        {empty !== undefined ? <option value="">{empty}</option> : null}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </FormSelect>,
    );
  return { state, run, pending, input, area, select };
}
type Fields = ReturnType<typeof useFields>;

function Shell({
  label,
  form,
  button,
  hidden = {},
  children,
}: {
  label: string;
  form: Fields;
  button: string;
  hidden?: Record<string, string>;
  children: ReactNode;
}) {
  return (
    <form
      action={form.run}
      aria-label={label}
      className="flex max-w-xl flex-col gap-4"
      noValidate
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      <FormMessage state={form.state} />
      <div>
        <Button type="submit" disabled={form.pending}>
          {form.pending ? "Saving" : button}
        </Button>
      </div>
    </form>
  );
}

const PLATFORMS: Option[] = ENUM_VALUES.social_platform.map((p) => ({
  id: p,
  label: enumLabel("social_platform", p),
}));
const CHANNELS: Option[] = ENUM_VALUES.contact_channel.map((c) => ({
  id: c,
  label: enumLabel("contact_channel", c),
}));

// ---------------------------------------------------------------- creators

function ProfileFields({ form, sectors }: { form: Fields; sectors: Option[] }) {
  const { input, select } = form;
  return (
    <>
      {input("name", "Name", { required: true })}
      {input("handle", "Handle", { required: true, hint: "Such as @name." })}
      {select("platform", "Main platform", PLATFORMS, "Choose a platform")}
      {input("profile_url", "Profile link (optional)", {
        type: "url",
        hint: "A link that starts with https://. Nothing is read from that page.",
      })}
      {select("sector_id", "Sector", sectors, "Choose a sector")}
      {input("categories", "Niche tags (optional)", {
        hint: "Separate them with commas.",
      })}
      {input("city", "City (optional)")}
      {input("followers", "Followers (optional)", { numeric: true })}
      {input("avg_views", "Average views (optional)", { numeric: true })}
      {input("engagement_rate", "Engagement rate, percent (optional)", {
        numeric: true,
      })}
      <fieldset className="flex flex-col gap-4 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">
          Rate card, in rupees (optional)
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {RATE_FORMATS.map((format) => (
            <div key={format.id}>
              {input(`rate_${format.id}`, format.label, { numeric: true })}
            </div>
          ))}
        </div>
      </fieldset>
    </>
  );
}

function ContactFields({ form }: { form: Fields }) {
  return (
    <>
      <p className="text-muted-foreground text-xs">
        Only the Influencer department, the Digital Marketing Head, the Business
        Head and the Founder see the email address and the phone number.
      </p>
      {form.input("contact_email", "Email address (optional)", {
        type: "email",
      })}
      {form.input("contact_phone", "Phone number (optional)", { type: "tel" })}
      {form.input("manager_name", "Agent or manager (optional)", {
        hint: `Their name only. ${NO_CONTACT}`,
      })}
    </>
  );
}

export function NewCreatorForm({ sectors }: { sectors: Option[] }) {
  const form = useFields(createCreator, "creator");
  return (
    <Shell label="New creator" form={form} button="Add creator">
      <ProfileFields form={form} sectors={sectors} />
      <fieldset className="flex flex-col gap-4 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Contact details</legend>
        <ContactFields form={form} />
      </fieldset>
    </Shell>
  );
}

export function ProfileForm({
  id,
  start,
  sectors,
}: {
  id: string;
  start: Start;
  sectors: Option[];
}) {
  const form = useFields(saveProfile, "profile", start);
  return (
    <Shell label="Profile" form={form} button="Save profile" hidden={{ id }}>
      <ProfileFields form={form} sectors={sectors} />
    </Shell>
  );
}

export function ContactForm({ id, start }: { id: string; start: Start }) {
  const form = useFields(saveContact, "contact", start);
  return (
    <Shell
      label="Contact details"
      form={form}
      button="Save contact details"
      hidden={{ id }}
    >
      <ContactFields form={form} />
    </Shell>
  );
}

export function AssessmentForm({ id, start }: { id: string; start: Start }) {
  const form = useFields(saveAssessment, "assess", start);
  return (
    <Shell
      label="Score and use"
      form={form}
      button="Save score and use"
      hidden={{ id }}
    >
      {form.input("internal_score", "Score, 1 to 5 (optional)", {
        numeric: true,
        hint: "After a campaign. Empty means not scored.",
      })}
      {form.select(
        "status",
        "Use",
        [
          { id: "active", label: "In use" },
          { id: "do_not_use", label: "Do not use" },
        ],
        undefined,
        "A creator marked do not use cannot join a campaign.",
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------- outreach

export function LogOutreachForm({
  creatorId,
  about,
}: {
  creatorId: string;
  about: Option[];
}) {
  const form = useFields(logOutreach, "log");
  return (
    <Shell
      label="Log outreach"
      form={form}
      button="Log outreach"
      hidden={{ creator_id: creatorId }}
    >
      {form.select(
        "channel",
        "How you contacted them",
        CHANNELS,
        "Choose a way",
      )}
      {form.select(
        "about",
        "About (optional)",
        about,
        "No brand yet",
        "A campaign or a brand.",
      )}
      {form.input("follow_up_on", "Follow up on (optional)", { type: "date" })}
    </Shell>
  );
}

export function UpdateOutreachForm({
  id,
  creatorId,
  label,
  responded,
  start,
}: {
  id: string;
  creatorId: string;
  /** Tells this contact from the others, e.g. "Wed 24 Dec, 4:10 pm". */
  label: string;
  responded: boolean;
  start: Start;
}) {
  const form = useFields(updateOutreach, `outreach-${id}`, start);
  const values = form.state.values;
  return (
    <Shell
      label={`Update the contact of ${label}`}
      form={form}
      button="Save contact"
      hidden={{ id, creator_id: creatorId }}
    >
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="responded"
          defaultChecked={values ? values.responded === "on" : responded}
          className="size-4"
        />
        They replied
      </label>
      {form.input("follow_up_on", "Follow up on (optional)", { type: "date" })}
      {form.area(
        "outcome",
        "Outcome (optional)",
        `An outcome closes this contact and ends the follow-up. ${NO_CONTACT}`,
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------- campaigns

function CampaignFields({ form, owners }: { form: Fields; owners: Option[] }) {
  return (
    <>
      {form.input("name", "Campaign name", { required: true })}
      {form.area(
        "objective",
        "Objective (optional)",
        "Reach, sales, leads or an event.",
      )}
      {form.input("budget", "Budget, in rupees (optional)", { numeric: true })}
      {form.input("start_on", "Start date (optional)", { type: "date" })}
      {form.input("end_on", "End date (optional)", { type: "date" })}
      {form.select("owner_id", "Owner (optional)", owners, "No owner yet")}
    </>
  );
}

export function NewCampaignForm({
  brands,
  owners,
}: {
  brands: Option[];
  owners: Option[];
}) {
  const form = useFields(createCampaign, "campaign");
  return (
    <Shell label="New campaign" form={form} button="Add campaign">
      {form.select(
        "brand_id",
        "Brand",
        brands,
        "Choose a brand",
        "A campaign stays on its brand.",
      )}
      <CampaignFields form={form} owners={owners} />
    </Shell>
  );
}

export function CampaignForm({
  id,
  start,
  owners,
}: {
  id: string;
  start: Start;
  owners: Option[];
}) {
  const form = useFields(saveCampaign, "campaign", start);
  return (
    <Shell
      label="Campaign details"
      form={form}
      button="Save campaign"
      hidden={{ id }}
    >
      <CampaignFields form={form} owners={owners} />
      {form.select("status", "Status", CAMPAIGN_STATUSES)}
    </Shell>
  );
}

export function AddCreatorForm({
  campaignId,
  creators,
}: {
  campaignId: string;
  creators: Option[];
}) {
  const form = useFields(addCreator, "add");
  return (
    <Shell
      label="Add a creator"
      form={form}
      button="Add to the shortlist"
      hidden={{ campaign_id: campaignId }}
    >
      {form.select("creator_id", "Creator", creators, "Choose a creator")}
    </Shell>
  );
}

// ---------------------------------------------------------------- a creator in a campaign

/** One button per step this person may take now. */
export function MoveForm({
  id,
  from,
  moves,
}: {
  id: string;
  from: CreatorStatus;
  moves: Move[];
}) {
  const { state, run, pending } = useFields(moveEntry, "move");
  return (
    <form action={run} aria-label="Next step" className="flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="from" value={from} />
      <div className="flex flex-wrap gap-2">
        {moves.map((move) => (
          <Button
            key={move.to}
            type="submit"
            name="to"
            value={move.to}
            variant="outline"
            disabled={pending}
          >
            {move.label}
          </Button>
        ))}
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function GoLiveForm({ id }: { id: string }) {
  const form = useFields(goLive, "golive");
  return (
    <Shell label="Mark live" form={form} button="Mark live" hidden={{ id }}>
      {form.input("live_url", "Link to the live post", {
        type: "url",
        hint: LINK_HINT,
      })}
    </Shell>
  );
}

export function PlanForm({
  id,
  days,
  start,
}: {
  id: string;
  /** The days this person may set: the due day, also the received day, or neither. */
  days: "due" | "both" | "none";
  start: Start;
}) {
  const form = useFields(savePlan, "plan", start);
  return (
    <Shell
      label="Deliverables and dates"
      form={form}
      button="Save deliverables"
      hidden={{ id, days }}
    >
      {form.area(
        "deliverables",
        "What they post",
        `Such as 2 reels and 3 stories. ${NO_CONTACT}`,
      )}
      {days === "none"
        ? null
        : form.input("due_on", "Content due", { type: "date" })}
      {days === "both"
        ? form.input("received_on", "Content received", { type: "date" })
        : null}
    </Shell>
  );
}

export function FeeForm({ id, start }: { id: string; start: Start }) {
  const form = useFields(saveFee, "fee", start);
  return (
    <Shell label="Agreed fee" form={form} button="Save fee" hidden={{ id }}>
      {form.input("fee", "Fee, in rupees", {
        numeric: true,
        hint: "Enter 0 when nothing is paid, such as a product exchange.",
      })}
    </Shell>
  );
}

export function DisclosureForm({
  id,
  liveUrl,
  start,
}: {
  id: string;
  liveUrl: string;
  start: Start;
}) {
  const form = useFields(saveDisclosure, "check", start);
  return (
    <Shell
      label="Disclosure check"
      form={form}
      button="Save check"
      hidden={{ id, seen: liveUrl }}
    >
      {form.select(
        "disclosure",
        "The live post says it is an ad",
        [
          { id: "yes", label: "Yes" },
          { id: "no", label: "No" },
        ],
        "Not checked",
      )}
    </Shell>
  );
}

export function ResultsForm({ id, start }: { id: string; start: Start }) {
  const form = useFields(saveResults, "results", start);
  return (
    <Shell
      label="Live post and results"
      form={form}
      button="Save results"
      hidden={{ id }}
    >
      {form.input("live_url", "Link to the live post", {
        type: "url",
        hint: "A new link means the disclosure is checked again.",
      })}
      {form.input("reach", "Reach (optional)", { numeric: true })}
      {form.input("engagements", "Engagements (optional)", { numeric: true })}
      {form.input("clicks", "Clicks (optional)", { numeric: true })}
      {form.input("leads", "Leads or sales (optional)", { numeric: true })}
    </Shell>
  );
}

export function RightsForm({ id, start }: { id: string; start: Start }) {
  const form = useFields(saveRights, "rights", start);
  return (
    <Shell
      label="Usage rights"
      form={form}
      button="Save rights"
      hidden={{ id }}
    >
      {form.input("usage_rights_until", "Rights end on", {
        type: "date",
        hint: "The last day the brand may use the content.",
      })}
      {form.input("rights_doc_url", "Link to the signed agreement", {
        type: "url",
        hint: LINK_HINT,
      })}
    </Shell>
  );
}
