"use client";

import { useActionState } from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import type { StudioStage, StudioType } from "../_lib/model";
import {
  createItem,
  handOver,
  moveItem,
  recordReview,
  saveBrief,
  saveChecks,
  saveFiles,
  savePlan,
} from "../actions";
import { ActionForm } from "./ActionForm";

type Action = (
  previous: RegisterFormState,
  formData: FormData,
) => Promise<RegisterFormState>;

function useForm(action: Action) {
  const [state, run, pending] = useActionState<RegisterFormState, FormData>(
    action,
    {},
  );
  return {
    state,
    run,
    pending,
    errors: state.fields ?? {},
    values: state.values ?? {},
  };
}

function Choice({
  id,
  name,
  options,
  empty,
  value,
  ...aria
}: {
  id: string;
  name: string;
  options: readonly Option[];
  empty?: string;
  value: string;
} & Record<`aria-${string}`, unknown>) {
  return (
    <select
      id={id}
      name={name}
      defaultValue={value}
      className={INPUT}
      {...aria}
    >
      {empty !== undefined ? <option value="">{empty}</option> : null}
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

const TYPES: Option[] = ENUM_VALUES.studio_type.map((t) => ({
  id: t,
  label: enumLabel("studio_type", t),
}));

export interface PlanValues {
  type: StudioType | null;
  category_id: string | null;
  owner_id: string | null;
  sow_item_id: string | null;
  shoot_date: string | null;
  location: string | null;
  due_on: string | null;
}

function PlanFields({
  current,
  errors,
  values,
  categories,
}: {
  current: Omit<PlanValues, "owner_id" | "sow_item_id">;
  errors: Record<string, string>;
  values: Record<string, string>;
  categories: Option[];
}) {
  return (
    <>
      <Field id="studio-type" label="Type" error={errors.type}>
        <Choice
          id="studio-type"
          name="type"
          empty="Choose a type"
          options={TYPES}
          value={values.type ?? current.type ?? ""}
        />
      </Field>
      <Field id="studio-category" label="Category" error={errors.category_id}>
        <Choice
          id="studio-category"
          name="category_id"
          empty="Not chosen yet"
          options={categories}
          value={values.category_id ?? current.category_id ?? ""}
        />
      </Field>
      <Field id="studio-due" label="Delivery due" error={errors.due_on}>
        <input
          id="studio-due"
          name="due_on"
          type="date"
          defaultValue={values.due_on ?? current.due_on ?? ""}
          className={INPUT}
        />
      </Field>
      <Field
        id="studio-shoot"
        label="Shoot date"
        error={errors.shoot_date}
        hint="Needed for a shoot, photo, video or raw content."
      >
        <input
          id="studio-shoot"
          name="shoot_date"
          type="date"
          defaultValue={values.shoot_date ?? current.shoot_date ?? ""}
          className={INPUT}
        />
      </Field>
      <Field id="studio-location" label="Location" error={errors.location}>
        <input
          id="studio-location"
          name="location"
          maxLength={200}
          defaultValue={values.location ?? current.location ?? ""}
          className={INPUT}
        />
      </Field>
    </>
  );
}

const LINK_HINT = "A Drive link, starting with https://. Never a password.";

/** A new item: it starts at Brief (docs/02 F13). An employee's item is their own. */
export function NewItemForm({
  brands,
  categories,
  owners,
  me,
  picksOwner,
}: {
  brands: Option[];
  categories: Option[];
  owners: Option[];
  me: string;
  picksOwner: boolean;
}) {
  const { state, run, pending, errors, values } = useForm(createItem);
  return (
    <ActionForm action={run} label="New item">
      <Field id="studio-title" label="Title" error={errors.title}>
        <input
          id="studio-title"
          name="title"
          maxLength={200}
          defaultValue={values.title ?? ""}
          className={INPUT}
        />
      </Field>
      <Field id="studio-brand" label="Brand" error={errors.brand_id}>
        <Choice
          id="studio-brand"
          name="brand_id"
          empty="Choose a brand"
          options={brands}
          value={values.brand_id ?? ""}
        />
      </Field>
      {picksOwner ? (
        <Field id="studio-owner" label="Owner" error={errors.owner_id}>
          <Choice
            id="studio-owner"
            name="owner_id"
            empty="Choose an owner"
            options={owners}
            value={values.owner_id ?? me}
          />
        </Field>
      ) : (
        <input type="hidden" name="owner_id" value={me} />
      )}
      <PlanFields
        current={{
          type: null,
          category_id: null,
          shoot_date: null,
          location: null,
          due_on: null,
        }}
        errors={errors}
        values={values}
        categories={categories}
      />
      <Field
        id="studio-shot-list"
        label="Brief or shot list link"
        error={errors.shot_list_url}
        hint={LINK_HINT}
      >
        <input
          id="studio-shot-list"
          name="shot_list_url"
          type="url"
          defaultValue={values.shot_list_url ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Add item"}
        </Button>
      </div>
    </ActionForm>
  );
}

/** The Team Lead's part of the item (spec: filled by the Team Lead). */
export function PlanForm({
  id,
  current,
  categories,
  owners,
  sowLines,
}: {
  id: string;
  current: PlanValues;
  categories: Option[];
  owners: Option[];
  sowLines: Option[];
}) {
  const { state, run, pending, errors, values } = useForm(savePlan);
  return (
    <ActionForm action={run} label="Plan">
      <input type="hidden" name="id" value={id} />
      <Field id="studio-owner" label="Owner" error={errors.owner_id}>
        <Choice
          id="studio-owner"
          name="owner_id"
          options={owners}
          value={values.owner_id ?? current.owner_id ?? ""}
        />
      </Field>
      <PlanFields
        current={current}
        errors={errors}
        values={values}
        categories={categories}
      />
      <Field
        id="studio-sow"
        label="SOW line it delivers (optional)"
        error={errors.sow_item_id}
      >
        <Choice
          id="studio-sow"
          name="sow_item_id"
          empty="Not linked"
          options={sowLines}
          value={values.sow_item_id ?? current.sow_item_id ?? ""}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save plan"}
        </Button>
      </div>
    </ActionForm>
  );
}

/** Title, brief link and the confirmation. After production starts the brief stays confirmed. */
export function BriefForm({
  id,
  title,
  shotListUrl,
  ready,
  canConfirm,
}: {
  id: string;
  title: string;
  shotListUrl: string | null;
  ready: boolean;
  canConfirm: boolean;
}) {
  const { state, run, pending, errors, values } = useForm(saveBrief);
  return (
    <ActionForm action={run} label="Brief">
      <input type="hidden" name="id" value={id} />
      <Field id="studio-title" label="Title" error={errors.title}>
        <input
          id="studio-title"
          name="title"
          maxLength={200}
          defaultValue={values.title ?? title}
          className={INPUT}
        />
      </Field>
      <Field
        id="studio-shot-list"
        label="Brief or shot list link"
        error={errors.shot_list_url}
        hint={LINK_HINT}
      >
        <input
          id="studio-shot-list"
          name="shot_list_url"
          type="url"
          defaultValue={values.shot_list_url ?? shotListUrl ?? ""}
          className={INPUT}
        />
      </Field>
      {canConfirm ? <input type="hidden" name="confirm" value="1" /> : null}
      {canConfirm ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="brief_ready"
            defaultChecked={ready}
            className="size-4"
          />
          Brief, shot list, product and resources are ready
        </label>
      ) : null}
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save brief"}
        </Button>
      </div>
    </ActionForm>
  );
}

/** One button per stage the item may move to now. */
export function StageForm({ id, to }: { id: string; to: StudioStage[] }) {
  const { state, run, pending } = useForm(moveItem);
  return (
    <ActionForm
      action={run}
      label="Move to a stage"
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap gap-2">
        {to.map((stage) => (
          <Button
            key={stage}
            type="submit"
            name="to"
            value={stage}
            variant="outline"
            disabled={pending}
          >
            {stage === "cancelled"
              ? "Cancel item"
              : `Move to ${enumLabel("studio_stage", stage).toLowerCase()}`}
          </Button>
        ))}
      </div>
      <FormMessage state={state} />
    </ActionForm>
  );
}

export function FilesForm({
  id,
  assetUrl,
}: {
  id: string;
  assetUrl: string | null;
}) {
  const { state, run, pending, errors, values } = useForm(saveFiles);
  return (
    <ActionForm action={run} label="Final files">
      <input type="hidden" name="id" value={id} />
      <Field
        id="studio-assets"
        label="Final files link"
        error={errors.asset_url}
        hint={LINK_HINT}
      >
        <input
          id="studio-assets"
          name="asset_url"
          type="url"
          defaultValue={values.asset_url ?? assetUrl ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save files link"}
        </Button>
      </div>
    </ActionForm>
  );
}

/** The Team Lead's checks: rework; once delivered, the day and the files. */
export function ChecksForm({
  id,
  delivered,
  deliveredOn,
  checksFiles,
  handoverOk,
  rework,
  reworkReason,
}: {
  id: string;
  delivered: boolean;
  deliveredOn: string | null;
  /** False for someone who worked on the item. */
  checksFiles: boolean;
  handoverOk: boolean;
  rework: boolean;
  reworkReason: string | null;
}) {
  const { state, run, pending, errors, values } = useForm(saveChecks);
  return (
    <ActionForm action={run} label="Team Lead checks">
      <input type="hidden" name="id" value={id} />
      {delivered ? (
        <>
          <input type="hidden" name="delivered" value="1" />
          <Field
            id="studio-delivered"
            label="Delivered on"
            error={errors.delivered_on}
          >
            <input
              id="studio-delivered"
              name="delivered_on"
              type="date"
              defaultValue={values.delivered_on ?? deliveredOn ?? ""}
              className={INPUT}
            />
          </Field>
          {checksFiles ? (
            <>
              <input type="hidden" name="checks_files" value="1" />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="handover_ok"
                  defaultChecked={handoverOk}
                  className="size-4"
                />
                Files are named, organised and shared
              </label>
            </>
          ) : (
            <p className="text-muted-foreground text-sm">
              You worked on this item, so someone else checks its files.
            </p>
          )}
        </>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="rework"
          defaultChecked={rework}
          className="size-4"
        />
        Needed rework because of our own mistake
      </label>
      <Field
        id="studio-rework"
        label="Why it needed rework"
        error={errors.rework_reason}
      >
        <textarea
          id="studio-rework"
          name="rework_reason"
          rows={2}
          maxLength={1000}
          defaultValue={values.rework_reason ?? reworkReason ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save checks"}
        </Button>
      </div>
    </ActionForm>
  );
}

/** The internal review, or the client's answer written down for them. */
export function ReviewForm({
  id,
  client,
  assetUrl,
}: {
  id: string;
  client: boolean;
  /** The files on the page now: an approval is refused when they have changed since. */
  assetUrl: string | null;
}) {
  const { state, run, pending, errors, values } = useForm(recordReview);
  return (
    <ActionForm
      action={run}
      label={client ? "Client answer" : "Internal review"}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="files" value={assetUrl ?? ""} />
      <Field
        id="studio-decision"
        label={client ? "What the client said" : "Decision"}
        error={errors.decision}
        hint="Anything but approved sends the item to Changes."
      >
        <Choice
          id="studio-decision"
          name="decision"
          empty="Choose a decision"
          options={ENUM_VALUES.review_decision.map((d) => ({
            id: d,
            label: enumLabel("review_decision", d),
          }))}
          value={values.decision ?? ""}
        />
      </Field>
      {client ? null : (
        <Field
          id="studio-score"
          label="Score, 1 to 5 (optional)"
          error={errors.score}
        >
          <Choice
            id="studio-score"
            name="score"
            empty="No score"
            options={["1", "2", "3", "4", "5"].map((n) => ({
              id: n,
              label: n,
            }))}
            value={values.score ?? ""}
          />
        </Field>
      )}
      <Field
        id="studio-note"
        label="What to change"
        error={errors.note}
        hint="Needed unless it is approved."
      >
        <textarea
          id="studio-note"
          name="note"
          rows={3}
          maxLength={2000}
          defaultValue={values.note ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending
            ? "Saving"
            : client
              ? "Record the client's answer"
              : "Record review"}
        </Button>
      </div>
    </ActionForm>
  );
}

export function HandoverForm({
  id,
  departments,
}: {
  id: string;
  departments: Option[];
}) {
  const { state, run, pending, errors, values } = useForm(handOver);
  return (
    <ActionForm action={run} label="Hand over">
      <input type="hidden" name="id" value={id} />
      <Field
        id="studio-to"
        label="Next team"
        error={errors.to_department_id}
        hint="Their Team Lead accepts or declines it in Handoffs."
      >
        <Choice
          id="studio-to"
          name="to_department_id"
          empty="Choose a department"
          options={departments}
          value={values.to_department_id ?? ""}
        />
      </Field>
      <Field id="studio-agreed" label="Agreed date" error={errors.due_on}>
        <input
          id="studio-agreed"
          name="due_on"
          type="date"
          defaultValue={values.due_on ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending" : "Hand over"}
        </Button>
      </div>
    </ActionForm>
  );
}
