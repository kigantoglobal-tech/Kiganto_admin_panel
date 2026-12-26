import { useState } from "react";

/**
 * What was typed into an alert's form and not sent yet, per alert and action
 * (G-15). Closing the form, the window or opening another alert loses nothing;
 * only leaving the panel does, so the browser asks first while something is
 * here. Kept in memory: it goes when the person signs out.
 */
const unsent = new Map<string, unknown>();

const warn = (event: BeforeUnloadEvent) => event.preventDefault();

export function forget(key: string): void {
  unsent.delete(key);
  if (unsent.size === 0) window.removeEventListener("beforeunload", warn);
}

/** Every form of one alert. */
export function forgetAlert(alertId: string): void {
  for (const key of [...unsent.keys()])
    if (key.startsWith(`${alertId}:`)) forget(key);
}

/** State that is still there when the form is opened again; back at `start` it is forgotten. */
export function useUnsent<T extends string | object>(key: string, start: T) {
  const [value, setValue] = useState<T>(
    () => (unsent.get(key) as T | undefined) ?? start,
  );
  function set(next: T) {
    setValue(next);
    if (JSON.stringify(next) === JSON.stringify(start)) {
      forget(key);
      return;
    }
    unsent.set(key, next);
    window.addEventListener("beforeunload", warn);
  }
  return [value, set] as const;
}
