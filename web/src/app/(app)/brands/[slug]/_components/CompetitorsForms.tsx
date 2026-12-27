"use client";

import {
  Field,
  FormMessage,
  INPUT,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { keepTyped } from "@/lib/keep-typed";
import type { BrandFormState } from "../../actions";
import {
  type Filled,
  FilledNotice,
  SaveFilled,
  useAnnounce,
  useAnnouncedAction,
  useFilled,
  useFilledAction,
} from "../../_components/Filled";
import {
  saveCompetitor,
  saveCounts,
  saveRecommendation,
  setCompetitorArchived,
} from "./CompetitorsActions";
import type { CompetitorRecord, RecommendationRow } from "./CompetitorsData";
import {
  CHANNELS,
  FORMATS,
  RECOMMENDATION_SOURCE,
  isClosed,
  RECOMMENDATION_STATUS,
  type RecommendationStatus,
  type WeekCounts,
} from "./CompetitorsModel";

/**
 * The forms of the Competitors tab. Each keeps what was typed after a refused
 * save, and never saves over a change it has not shown (Filled.tsx).
 */

const FORM = "flex max-w-xl flex-col gap-4";

function Submit({ pending, label }: { pending: boolean; label: string }) {
  return (
    <div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving" : label}
      </Button>
    </div>
  );
}

// ------------------------------------------------------------- competitors

export function CompetitorForm({
  brandId,
  competitor,
}: {
  brandId: string;
  competitor?: CompetitorRecord;
}) {
  const filled = useFilled<Partial<CompetitorRecord>>(
    competitor ?? {},
    "updated_at",
  );
  return (
    <CompetitorFields key={filled.round} brandId={brandId} filled={filled} />
  );
}

function CompetitorFields({
  brandId,
  filled,
}: {
  brandId: string;
  filled: Filled<Partial<CompetitorRecord>>;
}) {
  const [state, action, pending] = useFilledAction(saveCompetitor, filled);
  const row = filled.start;
  const key = row.id ?? "new";
  const v = state.values;
  const text = (
    name: "name" | "website" | "meta_page_id" | "google_advertiser_id",
    label: string,
    hint?: string,
  ) => (
    <Field
      id={`competitor-${key}-${name}`}
      label={label}
      hint={hint}
      error={state.fields?.[name]}
    >
      <input
        id={`competitor-${key}-${name}`}
        name={name}
        required={name === "name"}
        autoComplete="off"
        defaultValue={v?.[name] ?? row[name] ?? ""}
        className={INPUT}
      />
    </Field>
  );
  return (
    <form
      action={action}
      aria-label={row.id ? `Edit ${row.name}` : "Add a competitor"}
      className={FORM}
    >
      <input type="hidden" name="brand_id" value={brandId} />
      {row.id ? (
        <>
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="seen" value={row.updated_at} />
        </>
      ) : null}
      {text("name", "Competitor")}
      {text("website", "Website (optional)", "A full https address.")}
      {text(
        "meta_page_id",
        "Meta page id (optional)",
        "Open its ads in the Meta Ad Library and paste the address here. Without it, the link searches for the name.",
      )}
      {text(
        "google_advertiser_id",
        "Google advertiser id (optional)",
        "Open it in the Google Ads Transparency Center and paste the address here. The id starts with AR.",
      )}
      <Field
        id={`competitor-${key}-notes`}
        label="Notes (optional)"
        error={state.fields?.notes}
      >
        <textarea
          id={`competitor-${key}-notes`}
          name="notes"
          rows={2}
          maxLength={2000}
          defaultValue={v?.notes ?? row.notes ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <SaveFilled
        filled={filled}
        pending={pending}
        label={row.id ? "Save competitor" : "Add competitor"}
      />
    </form>
  );
}

export function ArchiveCompetitorForm({
  id,
  name,
}: {
  id: string;
  name: string;
}) {
  const [state, action, pending] = useAnnouncedAction(
    setCompetitorArchived,
    `${name} is archived. It is listed under Archived competitors.`,
  );
  return (
    <form action={action} aria-label={`Archive ${name}`} className={FORM}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="archived" value="true" />
      <p className="text-muted-foreground">
        {name} leaves this list and is not counted any more. Its earlier weeks
        stay, and it can be brought back.
      </p>
      <FormMessage state={state} />
      <Submit pending={pending} label="Archive competitor" />
    </form>
  );
}

export function BringCompetitorBackForm({
  id,
  name,
}: {
  id: string;
  name: string;
}) {
  const [state, action, pending] = useAnnouncedAction(
    setCompetitorArchived,
    `${name} is back in the list.`,
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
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

// ------------------------------------------------------------- this week's counts

export function CountsForm({
  id,
  name,
  week,
}: {
  id: string;
  name: string;
  week: WeekCounts;
}) {
  const filled = useFilled<WeekCounts>(week, "version");
  return (
    <CountsFields key={filled.round} id={id} name={name} filled={filled} />
  );
}

function CountsFields({
  id,
  name,
  filled,
}: {
  id: string;
  name: string;
  filled: Filled<WeekCounts>;
}) {
  const [state, action, pending] = useFilledAction(saveCounts, filled);
  const week = filled.start;
  const v = state.values;
  const number = (
    field: "active_ads_meta" | "active_ads_google" | "posts_per_week",
    label: string,
  ) => (
    <Field
      id={`count-${id}-${field}`}
      label={label}
      error={state.fields?.[field]}
    >
      <input
        id={`count-${id}-${field}`}
        name={field}
        inputMode={field === "posts_per_week" ? "decimal" : "numeric"}
        autoComplete="off"
        defaultValue={v?.[field] ?? week[field]?.toString() ?? ""}
        className={INPUT}
      />
    </Field>
  );
  const ticks = (
    legend: string,
    prefix: "format" | "channel",
    names: readonly string[],
    stored: string[] | null,
  ) => (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {[...new Set([...names, ...(stored ?? [])])].map((one) => (
          <label key={one} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name={`${prefix}:${one}`}
              defaultChecked={
                v
                  ? v[`${prefix}:${one}`] === "on"
                  : (stored?.includes(one) ?? false)
              }
            />
            {one}
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <form
      action={action}
      aria-label={`Count this week for ${name}`}
      className={FORM}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="week" value={week.week} />
      <input type="hidden" name="seen" value={week.updated_at ?? ""} />
      <p className="text-muted-foreground">
        For the week of {formatDate(week.week)}. Leave empty what you did not
        count. Enter 0 only when there are none.
      </p>
      {number("active_ads_meta", "Active Meta ads")}
      {number("active_ads_google", "Active Google ads")}
      {ticks("Main formats", "format", FORMATS, week.main_formats)}
      {ticks("Channels", "channel", CHANNELS, week.channels)}
      {number("posts_per_week", "Posts a week")}
      <Field
        id={`count-${id}-differentiators`}
        label="What they do differently (optional)"
        error={state.fields?.differentiators}
      >
        <textarea
          id={`count-${id}-differentiators`}
          name="differentiators"
          rows={2}
          maxLength={2000}
          defaultValue={v?.differentiators ?? week.differentiators ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <SaveFilled filled={filled} pending={pending} label="Save this week" />
    </form>
  );
}

// ------------------------------------------------------------- recommendations

export function RecommendationForm({
  brand,
  row,
}: {
  brand: { id: string; name: string };
  row?: RecommendationRow;
}) {
  const filled = useFilled<Partial<RecommendationRow>>(row ?? {}, "updated_at");
  return (
    <RecommendationFields key={filled.round} brand={brand} filled={filled} />
  );
}

function RecommendationFields({
  brand,
  filled,
}: {
  brand: { id: string; name: string };
  filled: Filled<Partial<RecommendationRow>>;
}) {
  const say = useAnnounce();
  const row = filled.start;
  const save = async (previous: BrandFormState, data: FormData) => {
    const next = await keepTyped(
      saveRecommendation,
      row.id ? "harmless" : "look",
    )(previous, data);
    const status = data.get("status") as RecommendationStatus;
    // The row goes to the other list, and this form with it.
    if (next.saved && row.status && isClosed(status) !== isClosed(row.status))
      say(
        isClosed(status)
          ? `Saved as ${RECOMMENDATION_STATUS[status].toLowerCase()}. It is under Done and rejected recommendations.`
          : `Saved as ${RECOMMENDATION_STATUS[status].toLowerCase()}. It is with the open recommendations.`,
      );
    return next;
  };
  const [state, action, pending] = useFilledAction(save, filled);
  const key = row.id ?? "new";
  const v = state.values;
  const f = state.fields ?? {};
  return (
    <form
      action={action}
      aria-label={row.id ? "Update the recommendation" : "Add a recommendation"}
      className={FORM}
    >
      <input type="hidden" name="brand_id" value={brand.id} />
      {row.id ? (
        <>
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="seen" value={row.updated_at} />
        </>
      ) : null}
      <Field
        id={`recommendation-${key}-text`}
        label={`What should ${brand.name} change?`}
        error={f.text}
      >
        <textarea
          id={`recommendation-${key}-text`}
          name="text"
          rows={3}
          required
          maxLength={2000}
          defaultValue={v?.text ?? row.text ?? ""}
          className={INPUT}
        />
      </Field>
      <Field
        id={`recommendation-${key}-source`}
        label="Where it comes from (optional)"
        error={f.source}
      >
        <FormSelect
          id={`recommendation-${key}-source`}
          name="source"
          defaultValue={v?.source ?? row.source ?? ""}
          className={INPUT}
        >
          <option value="">Not noted</option>
          {Object.entries(RECOMMENDATION_SOURCE).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </FormSelect>
      </Field>
      {row.id ? (
        <Field
          id={`recommendation-${key}-status`}
          label="Status"
          error={f.status}
        >
          <FormSelect
            id={`recommendation-${key}-status`}
            name="status"
            defaultValue={v?.status ?? row.status ?? "open"}
            className={INPUT}
          >
            {Object.entries(RECOMMENDATION_STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </FormSelect>
        </Field>
      ) : null}
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <SaveFilled
        filled={filled}
        pending={pending}
        label={row.id ? "Save recommendation" : "Add recommendation"}
      />
    </form>
  );
}
