import type { ComponentProps } from "react";

/**
 * The dropdown for a form with an action (`<form action={...}>`).
 *
 * React resets such a form after every save. Text fields then show their
 * current `defaultValue`, but a plain `<select>` goes back to the option it
 * was first shown with, so the next save would send that one unnoticed. This
 * one is made anew when `defaultValue` changes.
 *
 * Use: `defaultValue={state.values?.x ?? stored ?? start}`, and let the
 * action return `values` when it refuses. A tick box needs no component:
 * `defaultChecked={state.values ? state.values.x === "on" : stored}`. Do not
 * use `value` or `checked` with state in such a form: the reset does not
 * tell React. Forms that save in `onSubmit` are not reset and may.
 */
export function FormSelect(
  props: Omit<ComponentProps<"select">, "value" | "defaultValue"> & {
    defaultValue: string;
  },
) {
  return <select key={props.defaultValue} {...props} />;
}
