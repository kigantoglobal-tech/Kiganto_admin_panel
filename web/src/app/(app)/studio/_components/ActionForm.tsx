"use client";

import { type ReactNode, startTransition } from "react";

/**
 * A form for a Server Action that keeps what the person chose. React resets a
 * form after its action, saved or refused, and that puts a select or checkbox
 * back to its first value. Here the submit runs the action itself, so nothing
 * is reset; without JavaScript the plain form action still works.
 */
export function ActionForm({
  action,
  label,
  className = "flex max-w-xl flex-col gap-4",
  children,
}: {
  action: (formData: FormData) => void;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <form
      action={action}
      aria-label={label}
      className={className}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const { submitter } = event.nativeEvent as SubmitEvent;
        const data = new FormData(event.currentTarget, submitter);
        startTransition(() => action(data));
      }}
    >
      {children}
    </form>
  );
}
