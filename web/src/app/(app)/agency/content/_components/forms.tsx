"use client";

import { useActionState, useState } from "react";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { ActionForm } from "@/app/(app)/studio/_components/ActionForm";
import { Button } from "@/components/ui/button";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import { keepTyped } from "@/lib/keep-typed";
import { type Fields, Shell, useFields } from "../../_components/saved-form";
import type { FormState, Start } from "../../_lib/form-state";
import {
  chooseTemplate,
  createAccount,
  createPost,
  createShortPost,
  createTemplate,
  movePost,
  passQc,
  publishPost,
  recordLive,
  reviewPost,
  saveAccount,
  saveCorrect,
  saveLive,
  savePeople,
  savePost,
  saveTemplate,
  takeBackLive,
} from "../actions";
import type { AccountChoice } from "../_lib/data";
import type { CheckPoint, ContentStatus } from "../_lib/model";

/** The content forms. Those over a stored row never save over a newer one (agency/_components/saved-form.tsx). */

const FORMATS: Option[] = ENUM_VALUES.content_format.map((f) => ({
  id: f,
  label: enumLabel("content_format", f),
}));
const PLATFORMS: Option[] = ENUM_VALUES.social_platform.map((p) => ({
  id: p,
  label: enumLabel("social_platform", p),
}));
const LINK_HINT = "A link that starts with https://. Never a password.";

/** The choice that is stored stays in the list, also when the reader cannot see it any more. */
const withStored = (options: Option[], stored: string | undefined): Option[] =>
  !stored || options.some((o) => o.id === stored)
    ? options
    : [
        ...options,
        { id: stored, label: "The one chosen now (hidden from you)" },
      ];

// ---------------------------------------------------------------- posts

function CaptionField({ form }: { form: Fields }) {
  return form.area(
    "caption",
    "Caption (optional)",
    "The words that go out.",
    6,
  );
}

export function NewPostForm({
  brands,
  owners,
  brandId,
  plannedAt,
}: {
  brands: Option[];
  /** Given to the Team Lead only: others add posts for themselves. */
  owners: Option[] | null;
  brandId: string | null;
  plannedAt: string;
}) {
  // Filled with what the page was opened for: a brand, a day.
  const form = useFields(
    createPost,
    "post",
    { brand_id: brandId ?? "", planned_publish_at: plannedAt },
    "look",
  );
  const { input, select } = form;
  return (
    <Shell label="New post" form={form} button="Add post">
      {select("brand_id", "Brand", brands, "Choose a brand")}
      {input("title", "Working title", { required: true })}
      {select("format", "Format", FORMATS, "Choose a format")}
      {input("planned_publish_at", "Planned date and time", {
        type: "datetime-local",
        required: true,
        hint: "In India time.",
      })}
      <CaptionField form={form} />
      {owners ? (
        <>
          {select("owner_id", "Owner", owners, "Me")}
          {select("designer_id", "Designer (optional)", owners, "None yet")}
        </>
      ) : null}
    </Shell>
  );
}

/** Beside the calendar: enough to put a post on it. Its page has the caption, the creative and the people. */
export function ShortPostForm({
  brands,
  accounts,
  day,
  time,
}: {
  brands: Option[];
  /** Of every brand; null: they could not be read. The form still works. */
  accounts: AccountChoice[] | null;
  day: string;
  time: string;
}) {
  const form = useFields(
    createShortPost,
    "short",
    { brand_id: "", day, time },
    "look",
  );
  const [brand, setBrand] = useState("");
  const own = (accounts ?? []).filter((a) => a.brandId === brand);
  return (
    <div
      onChange={(event) => {
        const field = event.target as unknown as HTMLSelectElement;
        if (field.name === "brand_id") setBrand(field.value);
      }}
    >
      <Shell label="Add a post" form={form} button="Add to calendar">
        {form.select("brand_id", "Brand", brands, "Choose a brand")}
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            {form.input("day", "Date", { type: "date", required: true })}
          </div>
          <div className="min-w-0">
            {form.input("time", "Time", { type: "time", required: true })}
          </div>
        </div>
        {/* Made anew for another brand: an account belongs to one brand. */}
        <div key={brand} className="contents">
          {form.select(
            "social_account_id",
            "Account (optional)",
            own,
            "Not chosen yet",
            brand === ""
              ? "Choose the brand first."
              : accounts === null
                ? "The accounts could not be loaded. Choose it later, on the post."
                : own.length === 0
                  ? "This brand has no account in the panel yet."
                  : undefined,
          )}
        </div>
        {form.select("format", "Format", FORMATS, "Choose a format")}
        {form.input("title", "Post title or hook", { required: true })}
      </Shell>
    </div>
  );
}

export function PostForm({
  id,
  start,
  accounts,
  studioItems,
  sowLines,
}: {
  id: string;
  start: Start;
  accounts: Option[];
  studioItems: Option[];
  /** null: they could not be read. The form still works. */
  sowLines: Option[] | null;
}) {
  const form = useFields(savePost, "edit", start);
  const { input, select } = form;
  return (
    <Shell label="Post" form={form} button="Save post" hidden={{ id }}>
      {input("title", "Working title", { required: true })}
      {select("format", "Format", FORMATS)}
      {select(
        "social_account_id",
        "Account",
        withStored(accounts, start.social_account_id),
        "Not chosen yet",
        accounts.length === 0
          ? "This brand has no account in the panel yet. The Team Lead adds it under Social accounts."
          : "Needed before the post is scheduled.",
      )}
      {input("planned_publish_at", "Planned date and time", {
        type: "datetime-local",
        required: true,
        hint: "In India time.",
      })}
      <CaptionField form={form} />
      {select(
        "studio_item_id",
        "Studio item used (optional)",
        withStored(studioItems, start.studio_item_id),
        "None",
      )}
      {input("asset_url", "Final creative (optional)", {
        type: "url",
        hint: `When it is not a Studio item. ${LINK_HINT}`,
      })}
      {select(
        "sow_item_id",
        "SOW line it delivers (optional)",
        withStored(sowLines ?? [], start.sow_item_id),
        "Not linked",
        sowLines === null
          ? "The lines could not be loaded. Reload the page to choose one."
          : "Once the post is published it counts as delivered on this line, in that month.",
      )}
    </Shell>
  );
}

export function PeopleForm({
  id,
  start,
  people,
}: {
  id: string;
  start: Start;
  people: Option[];
}) {
  const form = useFields(savePeople, "people", start);
  return (
    <Shell
      label="Owner and designer"
      form={form}
      button="Save people"
      hidden={{ id }}
    >
      {form.select("owner_id", "Owner", withStored(people, start.owner_id))}
      {form.select(
        "designer_id",
        "Designer or editor",
        withStored(people, start.designer_id),
        "None",
      )}
    </Shell>
  );
}

const MOVES: Partial<Record<ContentStatus, string>> = {
  brief: "Start the brief",
  in_production: "To production",
  internal_review: "Send for review",
  client_review: "Send to the client",
  approved: "Approve",
  scheduled: "Mark as scheduled",
  cancelled: "Cancel the post",
  idea: "Back to idea",
};
/** What a move is called from where the post is now. */
const moveLabel = (from: ContentStatus, to: ContentStatus) => {
  if (from === "in_production" && to === "brief") return "Back to the brief";
  if (from === "scheduled" && to === "approved") return "Take off the schedule";
  if (from === "published") return "It was not published: check it again";
  if (from === "cancelled") return "Open again";
  if (
    to === "internal_review" &&
    ["client_review", "approved", "scheduled"].includes(from)
  )
    return "Back to internal review";
  if (to === "client_review" && from === "approved")
    return "Back to the client";
  if (to === "in_production" && from !== "brief") return "Back to production";
  return MOVES[to] ?? enumLabel("content_status", to);
};

/** One button for each status the post can go to; Published has its own form, with the link. */
export function MoveForm({
  id,
  from,
  to,
}: {
  id: string;
  from: ContentStatus;
  to: ContentStatus[];
}) {
  const [state, run, pending] = useActionState<FormState, FormData>(
    keepTyped(movePost, "harmless"),
    {},
  );
  return (
    <ActionForm
      action={run}
      label="Move the post"
      className="flex max-w-xl flex-col gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="from" value={from} />
      <div className="flex flex-wrap gap-2">
        {to.map((status) => (
          <Button
            key={status}
            type="submit"
            name="to"
            value={status}
            variant="outline"
            disabled={pending}
          >
            {moveLabel(from, status)}
          </Button>
        ))}
      </div>
      <FormMessage state={state} />
    </ActionForm>
  );
}

/** The next step of one post on a day card: one button, named with the post for a screen reader. */
export function StepForm({
  id,
  title,
  from,
  to,
}: {
  id: string;
  title: string;
  from: ContentStatus;
  to: ContentStatus;
}) {
  const [state, run, pending] = useActionState<FormState, FormData>(
    keepTyped(movePost, "harmless"),
    {},
  );
  const label = moveLabel(from, to);
  return (
    <ActionForm
      action={run}
      label={`Next step for ${title}`}
      className="flex flex-col items-start gap-1.5"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        disabled={pending}
        aria-label={`${label}: ${title}`}
      >
        {label}
      </Button>
      <FormMessage state={state} />
    </ActionForm>
  );
}

function LiveFields({ form }: { form: Fields }) {
  return (
    <>
      {form.input("published_url", "Link to the live post", {
        type: "url",
        hint: "Its figures are read from this link every night. For LinkedIn use the link with urn:li:share or urn:li:ugcPost in it.",
      })}
      {form.input("published_at", "Went live at (optional)", {
        type: "datetime-local",
        hint: "In India time. Empty: now.",
      })}
    </>
  );
}

export function PublishForm({ id }: { id: string }) {
  const form = useFields(publishPost, "publish");
  return (
    <Shell
      label="Mark as published"
      form={form}
      button="Mark as published"
      hidden={{ id }}
    >
      <LiveFields form={form} />
    </Shell>
  );
}
export function RecordLiveForm({ id }: { id: string }) {
  const form = useFields(recordLive, "record");
  return (
    <Shell
      label="Went out without QC"
      form={form}
      button="Record the live post"
      hidden={{ id }}
    >
      <LiveFields form={form} />
    </Shell>
  );
}
export function LiveForm({ id, start }: { id: string; start: Start }) {
  const form = useFields(saveLive, "live", start);
  return (
    <Shell label="Live post" form={form} button="Save link" hidden={{ id }}>
      <LiveFields form={form} />
    </Shell>
  );
}

function OneButton({
  action,
  id,
  label,
  form,
}: {
  action: (previous: FormState, formData: FormData) => Promise<FormState>;
  id: string;
  label: string;
  /** The form's name, when several look the same on the page. */
  form: string;
}) {
  const [state, run, pending] = useActionState<FormState, FormData>(
    keepTyped(action, "harmless"),
    {},
  );
  return (
    <ActionForm action={run} label={form} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {label}
        </Button>
      </div>
      <FormMessage state={state} />
    </ActionForm>
  );
}
export function TakeBackForm({ id }: { id: string }) {
  return (
    <OneButton
      action={takeBackLive}
      id={id}
      label="It is not live: take the link back"
      form="Take the link back"
    />
  );
}

export function CorrectForm({ id, correct }: { id: string; correct: boolean }) {
  const [state, run, pending] = useActionState<FormState, FormData>(
    keepTyped(saveCorrect, "harmless"),
    {},
  );
  return (
    <form
      action={run}
      aria-label="Was it right"
      className="flex flex-col gap-2 text-sm"
    >
      <input type="hidden" name="id" value={id} />
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          name="publish_correct"
          defaultChecked={
            state.values ? state.values.publish_correct === "on" : correct
          }
          className="size-4 shrink-0"
        />
        The right copy, creative, tags and time went out
      </label>
      <FormMessage state={state} />
      <div>
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          Save this check
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- QC and reviews

/**
 * The checklist, for one version of the post. Give it a key of that version and of the points: when either changes, the
 * answers were for something else, and the form starts again.
 */
export function QcForm({
  id,
  version,
  template,
  late,
}: {
  id: string;
  version: number;
  template: { id: string; name: string; points: CheckPoint[] };
  /** The post is scheduled or live already. */
  late: boolean;
}) {
  const [state, run, pending] = useActionState<FormState, FormData>(
    keepTyped(passQc, "harmless"),
    {},
  );
  return (
    <ActionForm action={run} label="QC checklist">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="template_id" value={template.id} />
      <p className="text-muted-foreground text-sm wrap-anywhere">
        {template.name}. QC passes when every point is yes. If one is not, ask
        for changes.
      </p>
      <ol className="flex flex-col divide-y rounded-xl border">
        {template.points.map((point) => (
          <li key={point.code} className="px-3 py-2">
            <fieldset className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
              <legend className="float-left min-w-0 wrap-anywhere">
                {point.question}
              </legend>
              <input
                type="hidden"
                name={`question:${point.code}`}
                value={point.question}
              />
              <span className="flex flex-wrap gap-3">
                {(point.required
                  ? ([
                      ["yes", "Yes"],
                      ["no", "No"],
                    ] as const)
                  : ([
                      ["yes", "Yes"],
                      ["no", "No"],
                      ["na", "Does not apply"],
                    ] as const)
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-1.5 py-1">
                    <input
                      type="radio"
                      name={`answer:${point.code}`}
                      value={value}
                      className="size-4"
                    />
                    {label}
                  </label>
                ))}
              </span>
            </fieldset>
          </li>
        ))}
      </ol>
      {late ? (
        <Field
          id="qc-late"
          label="Why does QC come after the post?"
          error={state.fields?.qc_late_reason}
        >
          <textarea
            id="qc-late"
            name="qc_late_reason"
            rows={2}
            className={INPUT}
          />
        </Field>
      ) : null}
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Pass QC"}
        </Button>
      </div>
    </ActionForm>
  );
}

/** Give it key={version}, as QcForm. */
export function ReviewForm({
  id,
  version,
  client,
}: {
  id: string;
  version: number;
  client: boolean;
}) {
  const [state, run, pending] = useActionState<FormState, FormData>(
    keepTyped(reviewPost),
    {},
  );
  return (
    <ActionForm
      action={run}
      label={client ? "Client answer" : "Ask for changes"}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={version} />
      {client ? (
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend className="mb-1 font-medium">What did the client say?</legend>
          {(
            [
              ["approved", "Approved"],
              ["changes_requested", "Wants changes"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 py-1">
              <input
                type="radio"
                name="decision"
                value={value}
                className="size-4"
              />
              {label}
            </label>
          ))}
          {state.fields?.decision ? (
            <p role="alert" className="text-status-critical">
              {state.fields.decision}
            </p>
          ) : null}
        </fieldset>
      ) : (
        <input type="hidden" name="decision" value="changes_requested" />
      )}
      <Field
        id="review-note"
        label={client ? "Note (needed for changes)" : "What should change?"}
        error={state.fields?.note}
      >
        <textarea id="review-note" name="note" rows={3} className={INPUT} />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button
          type="submit"
          variant={client ? "default" : "outline"}
          disabled={pending}
        >
          {pending
            ? "Saving"
            : client
              ? "Record the answer"
              : "Ask for changes"}
        </Button>
      </div>
    </ActionForm>
  );
}

// ---------------------------------------------------------------- accounts

function AccountFields({
  form,
  people,
  stored,
}: {
  form: Fields;
  people: Option[];
  stored?: string;
}) {
  return (
    <>
      {form.input("handle", "Handle", {
        required: true,
        hint: "Such as @name. For a YouTube channel without one, its channel id.",
      })}
      {form.input(
        "posts_per_month_target",
        "Planned posts a month (optional)",
        {
          numeric: true,
          hint: "From the SOW. The posts behind plan alert counts against it.",
        },
      )}
      {form.select(
        "owner_id",
        "Owner",
        withStored(people, stored),
        "None: the Team Lead",
      )}
    </>
  );
}

export function NewAccountForm({
  brands,
  people,
}: {
  brands: Option[];
  people: Option[];
}) {
  const form = useFields(createAccount, "account");
  return (
    <Shell label="New social account" form={form} button="Add account">
      {form.select("brand_id", "Brand", brands, "Choose a brand")}
      {form.select("platform", "Platform", PLATFORMS, "Choose a platform")}
      <AccountFields form={form} people={people} />
    </Shell>
  );
}

export function AccountForm({
  id,
  name,
  start,
  people,
}: {
  id: string;
  /** Platform and handle: several of these forms are on one page. */
  name: string;
  start: Start;
  people: Option[];
}) {
  const form = useFields(saveAccount, `account-${id}`, start);
  return (
    <Shell
      label={`Edit ${name}`}
      form={form}
      button="Save account"
      hidden={{ id }}
    >
      <AccountFields form={form} people={people} stored={start.owner_id} />
    </Shell>
  );
}

// ---------------------------------------------------------------- checklists

function TemplateFields({ form }: { form: Fields }) {
  return (
    <>
      {form.input("name", "Name", { required: true })}
      {form.area(
        "points",
        "Points",
        "One on each line, said so that yes means it is right. Put a question mark in front of a point that may not apply.",
        12,
      )}
    </>
  );
}

export function NewTemplateForm() {
  const form = useFields(createTemplate, "template");
  return (
    <Shell label="New checklist" form={form} button="Add checklist">
      <TemplateFields form={form} />
    </Shell>
  );
}

export function TemplateForm({
  id,
  name,
  start,
}: {
  id: string;
  name: string;
  start: Start;
}) {
  const form = useFields(saveTemplate, `template-${id}`, start);
  return (
    <Shell
      label={`Edit ${name}`}
      form={form}
      button="Save checklist"
      hidden={{ id }}
    >
      <TemplateFields form={form} />
    </Shell>
  );
}

export function UseTemplateForm({ id, name }: { id: string; name: string }) {
  return (
    <OneButton
      action={chooseTemplate}
      id={id}
      label="Use this one from now on"
      form={`Use ${name}`}
    />
  );
}
