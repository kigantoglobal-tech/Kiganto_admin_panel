"use client";

import { useActionState } from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import type { StudioCategory } from "../_lib/data";
import { addCategory, saveCategory } from "../actions";
import { ActionForm } from "./ActionForm";

export function AddCategoryForm() {
  const [state, run, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(addCategory, "harmless"),
    {},
  );
  return (
    <ActionForm action={run} label="Add a category">
      <Field id="category-new" label="New category" error={state.fields?.name}>
        <input
          id="category-new"
          name="name"
          maxLength={80}
          defaultValue={state.values?.name ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Add category"}
        </Button>
      </div>
    </ActionForm>
  );
}

/** Rename a category, or stop offering it. Items that use it keep it. */
export function CategoryRow({ category }: { category: StudioCategory }) {
  const [state, run, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(saveCategory, "harmless"),
    {},
  );
  const id = `category-${category.id}`;
  return (
    <ActionForm
      action={run}
      label={`Category ${category.name}`}
      className="flex flex-wrap items-center gap-3"
    >
      <input type="hidden" name="id" value={category.id} />
      <input
        id={id}
        name="name"
        aria-label={`Name of ${category.name}`}
        aria-invalid={state.fields?.name ? true : undefined}
        aria-describedby={state.fields?.name ? `${id}-error` : undefined}
        maxLength={80}
        defaultValue={category.name}
        className={`${INPUT} min-w-0 flex-1 basis-56`}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="active"
          defaultChecked={category.active}
          className="size-4"
        />
        In use
      </label>
      <Button
        type="submit"
        variant="outline"
        disabled={pending}
        aria-label={`Save ${category.name}`}
      >
        {pending ? "Saving" : "Save"}
      </Button>
      {state.fields?.name ? (
        <p id={`${id}-error`} className="text-status-critical text-sm">
          {state.fields.name}
        </p>
      ) : (
        <FormMessage state={state} />
      )}
    </ActionForm>
  );
}
