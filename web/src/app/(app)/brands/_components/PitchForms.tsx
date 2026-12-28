"use client";

import { useRouter } from "next/navigation";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { Field, FormMessage } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { FormActions, FormGrid, FormWide } from "@/components/data/FormCard";
import { FormSelect } from "@/components/forms/FormSelect";
import { useSay } from "@/components/forms/SaidArea";
import { Button } from "@/components/ui/button";
import type { EnumValue } from "@/lib/enums";
import { answerOr, asError, keepTyped } from "@/lib/keep-typed";
import { cn } from "@/lib/utils";
import type { BrandFormState } from "../actions";
import { logPitch, pitchNow, setPitchOutcome } from "../pitch-actions";

type Outcome = EnumValue<"pitch_outcome">;

const WORD =
  "text-muted-foreground inline-block rounded-md border border-dashed px-2 py-0.5 text-[13px]";
const PITCH =
  "text-link border-current/60 hover:bg-accent inline-flex min-h-7 items-center rounded-md border border-dashed px-2 text-[13px] font-medium disabled:opacity-60 pointer-coarse:min-h-10";

/**
 * A team the brand buys nothing from: where the last pitch stands, and the
 * button that logs one (P:1304 `pc`). One press is one line in the log; made
 * by mistake, it is taken back there.
 */
export function PitchCell({
  brand,
  departmentId,
  what,
  pitch,
}: {
  brand: { id: string; name: string };
  /** null: this person logs none. */
  departmentId: string | null;
  /** "Social media", "Kiganto AI". */
  what: string;
  pitch: { id: string; outcome: Outcome; word: string; about: string } | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // The pitch that stood here when the button was pressed, until the page has the new one.
  const [pressedAt, setPressedAt] = useState<string | null | undefined>();
  const now = pitch?.id ?? null;
  if (pressedAt !== undefined && pressedAt !== now) setPressedAt(undefined);
  const logged = pressedAt !== undefined;
  const word = useRef<HTMLSpanElement>(null);
  // The pressed button is gone: the word that took its place gets the focus.
  useEffect(() => {
    if (logged) word.current?.focus();
  }, [logged]);
  const again = pitch?.outcome === "declined";
  const shown = logged
    ? { word: "Waiting", about: `${what} pitched to ${brand.name} today` }
    : pitch;
  return (
    <span className="flex flex-col items-start gap-1">
      {shown ? (
        <span ref={word} tabIndex={-1} className={WORD} title={shown.about}>
          {shown.word}
          <span className="sr-only">. {shown.about}</span>
        </span>
      ) : null}
      {departmentId && !logged && (!pitch || again) ? (
        <button
          type="button"
          className={PITCH}
          disabled={pending}
          aria-label={`Pitch${again ? " again" : ""}: ${what} to ${brand.name}`}
          onClick={() =>
            startTransition(async () => {
              const answer = await answerOr(
                pitchNow({ brandId: brand.id, departmentId }),
                asError,
                "harmless",
              );
              setError(answer.ok ? null : answer.error);
              if (!answer.ok) return;
              setPressedAt(now);
              router.refresh();
            })
          }
        >
          {again ? "Pitch again" : "Pitch"}
        </button>
      ) : shown ? null : (
        <span className="text-muted-foreground">
          <span aria-hidden="true">—</span>
          <span className="sr-only">Not taken, not pitched</span>
        </span>
      )}
      {error ? (
        <span
          role="alert"
          className="text-status-critical block w-44 text-[13px]"
        >
          {error}
        </span>
      ) : null}
    </span>
  );
}

const STEPS: Readonly<
  Record<
    "waiting" | "answered",
    {
      to: Outcome;
      label: string;
      done: string;
      variant: "default" | "outline" | "ghost";
    }[]
  >
> = {
  waiting: [
    { to: "accepted", label: "Accepted", done: "accepted", variant: "default" },
    { to: "declined", label: "Declined", done: "declined", variant: "outline" },
    {
      to: "cancelled",
      label: "Logged by mistake",
      done: "taken back",
      variant: "ghost",
    },
  ],
  answered: [
    {
      to: "waiting",
      label: "Back to waiting",
      done: "waiting again",
      variant: "ghost",
    },
  ],
};

/** What came of a pitch, for who may say so. */
export function OutcomeButtons({
  id,
  outcome,
  about,
}: {
  id: string;
  outcome: Outcome;
  /** "SEO to Demo Foods". */
  about: string;
}) {
  const router = useRouter();
  const say = useSay();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (outcome === "cancelled") return null;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-1.5">
        {STEPS[outcome === "waiting" ? "waiting" : "answered"].map((step) => (
          <Button
            key={step.to}
            type="button"
            size="sm"
            variant={step.variant}
            disabled={pending}
            aria-label={`${step.label}: ${about}`}
            onClick={() =>
              startTransition(async () => {
                const answer = await answerOr(
                  setPitchOutcome({ id, seen: outcome, outcome: step.to }),
                  asError,
                  "harmless",
                );
                setError(answer.ok ? null : answer.error);
                if (!answer.ok) return;
                say?.(`${about}: ${step.done}.`);
                router.refresh();
              })
            }
          >
            {step.label}
          </Button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-status-critical text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface WhatOption {
  /** "Kiganto Studio". */
  group: string;
  /** departments.id. */
  departmentId: string;
  services: { id: string; name: string }[];
}

/** For one service, another day or a note; the matrix logs the rest with one press. */
export function LogPitchForm({
  brands,
  options,
  today,
}: {
  brands: { id: string; name: string }[];
  options: WhatOption[];
  today: string;
}) {
  const [state, action, pending] = useActionState<BrandFormState, FormData>(
    keepTyped(logPitch, "once"),
    {},
  );
  const { values = {}, fields = {} } = state;
  return (
    <form action={action} aria-label="Log a pitch">
      <FormGrid>
        <Field id="pitch-brand" label="Brand" error={fields.brand_id}>
          <FormSelect
            id="pitch-brand"
            name="brand_id"
            required
            defaultValue={values.brand_id ?? ""}
            className={INPUT}
          >
            <option value="" disabled>
              Choose a brand
            </option>
            {brands.map((brand) => (
              <option key={brand.id} value={brand.id}>
                {brand.name}
              </option>
            ))}
          </FormSelect>
        </Field>
        <Field id="pitch-what" label="What you offered" error={fields.what}>
          <FormSelect
            id="pitch-what"
            name="what"
            required
            defaultValue={values.what ?? ""}
            className={INPUT}
          >
            <option value="" disabled>
              Choose a service
            </option>
            {options.map((option) => (
              <optgroup key={option.departmentId} label={option.group}>
                <option value={option.departmentId}>
                  {option.group}, in general
                </option>
                {option.services.map((service) => (
                  <option
                    key={service.id}
                    value={`${option.departmentId}:${service.id}`}
                  >
                    {service.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </FormSelect>
        </Field>
        <Field id="pitch-day" label="Offered on" error={fields.pitched_on}>
          <input
            id="pitch-day"
            name="pitched_on"
            type="date"
            required
            max={today}
            defaultValue={values.pitched_on ?? today}
            className={INPUT}
          />
        </Field>
        <FormWide>
          <Field id="pitch-note" label="Note (optional)" error={fields.note}>
            <textarea
              id="pitch-note"
              name="note"
              rows={2}
              maxLength={2000}
              defaultValue={values.note ?? ""}
              className={cn(INPUT, "w-full")}
            />
          </Field>
        </FormWide>
        <FormActions>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving" : "Log the pitch"}
          </Button>
          <FormMessage state={state} />
        </FormActions>
      </FormGrid>
    </form>
  );
}
