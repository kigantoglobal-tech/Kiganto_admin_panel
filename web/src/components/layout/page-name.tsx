"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";

/** The name of the page on the screen, where its address holds only an id. */
let shown: { name: string } | null = null;
const listeners = new Set<() => void>();
function show(next: typeof shown): void {
  shown = next;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Says what the page is called, for the way back above it (Crumbs): "Brands /
 * Bloom Skincare". PageHead does it with every title that is plain text, so
 * nothing is read twice; a page without a PageHead puts it in itself.
 */
export function PageName({ name }: { name: string }) {
  useLayoutEffect(() => {
    const mine = { name };
    show(mine);
    return () => {
      if (shown === mine) show(null);
    };
  }, [name]);
  return null;
}

/** Null until the page has said it. */
export const usePageName = (): string | null =>
  useSyncExternalStore(
    subscribe,
    () => shown?.name ?? null,
    () => null,
  );
